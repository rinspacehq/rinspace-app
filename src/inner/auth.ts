import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';

import { siteOrigin } from '../navigation';
import { ApiError, callbackCode, oauthRedirect, postJson, request, scopes } from './api';
import type { Account, AppRegistration } from './api';

const legacyRegistrationKey = 'rinspace.inner.app.v3';
const registrationKey = 'rinspace.inner.app.v4';
const tokenKey = 'rinspace.inner.token.v3';
const storageOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const accountPath = '/api/v1/accounts/verify_credentials';

interface Session {
  token: string;
  account: Account;
  app?: AppRegistration;
}

async function registration(): Promise<AppRegistration> {
  const saved = await SecureStore.getItemAsync(registrationKey, storageOptions);
  if (saved) return JSON.parse(saved) as AppRegistration;
  const { client_id, client_secret } = await postJson<AppRegistration>('/api/v1/apps', {
    client_name: 'Rinspace App',
    redirect_uris: oauthRedirect,
    scopes,
    website: siteOrigin,
  });
  if (!client_id || !client_secret) throw new Error('Invalid app registration');
  const app = { client_id, client_secret };
  await SecureStore.setItemAsync(registrationKey, JSON.stringify(app), storageOptions);
  return app;
}

async function revoke(app: AppRegistration, token: string) {
  await postJson('/oauth/revoke', { ...app, token });
}

async function beginLogin() {
  const app = await registration();
  const state = Crypto.randomUUID();
  const verifier = Crypto.randomUUID() + Crypto.randomUUID();
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  const challenge = digest.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: app.client_id,
    redirect_uri: oauthRedirect,
    scope: scopes,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  const result = await WebBrowser.openAuthSessionAsync(`${siteOrigin}/oauth/authorize?${query}`, oauthRedirect);
  if (result.type !== 'success') return null;
  const code = callbackCode(result.url, state);
  if (!code) throw new Error('Invalid authorization response');

  const { access_token: token } = await postJson<{ access_token: string }>('/oauth/token', {
    ...app,
    code,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: oauthRedirect,
  });
  try {
    if (typeof token !== 'string' || !token) throw new Error('Missing access token');
    const account = await request<Account>(accountPath, {}, token);
    await SecureStore.setItemAsync(tokenKey, JSON.stringify({ token, app }), storageOptions);
    return { token, account, app };
  } catch (error) {
    if (token) await revoke(app, token).catch(() => undefined);
    throw error;
  }
}

export function useInnerSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState<'restore' | 'login' | 'logout' | null>('restore');
  const [error, setError] = useState<'restore' | 'login' | 'logout' | null>(null);
  const operation = useRef(false);

  const restore = useCallback(async () => {
    if (operation.current) return;
    operation.current = true;
    setBusy('restore');
    setError(null);
    try {
      const saved = await SecureStore.getItemAsync(tokenKey, storageOptions);
      if (!saved) return;
      const { token, app } = saved.startsWith('{') ? JSON.parse(saved) as Pick<Session, 'token' | 'app'> : { token: saved };
      setSession({ token, app, account: await request<Account>(accountPath, {}, token) });
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        setSession(null);
        await SecureStore.deleteItemAsync(tokenKey, storageOptions).catch(() => setError('restore'));
      } else {
        setError('restore');
      }
    } finally {
      operation.current = false;
      setBusy(null);
    }
  }, []);

  useEffect(() => { void restore(); }, [restore]);

  async function signIn() {
    if (operation.current) return false;
    operation.current = true;
    setBusy('login');
    setError(null);
    try {
      const next = await beginLogin();
      if (next) setSession(next);
      return Boolean(next);
    } catch {
      setError('login');
      return false;
    } finally {
      operation.current = false;
      setBusy(null);
    }
  }

  async function signOut() {
    if (!session || operation.current) return false;
    operation.current = true;
    setBusy('logout');
    setError(null);
    try {
      const legacy = session.app ? null : await SecureStore.getItemAsync(legacyRegistrationKey, storageOptions);
      if (session.app || legacy) await revoke(session.app ?? JSON.parse(legacy!) as AppRegistration, session.token);
      await SecureStore.deleteItemAsync(tokenKey, storageOptions);
      setSession(null);
      return true;
    } catch {
      setError('logout');
      return false;
    } finally {
      operation.current = false;
      setBusy(null);
    }
  }

  return { session, busy, error, restore, signIn, signOut };
}

export type InnerSession = ReturnType<typeof useInnerSession>;
