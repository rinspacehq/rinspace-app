import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';

import { siteOrigin } from '../navigation';
import { ApiError, oauthRedirect, postJson, request, scopes } from './api';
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
  parentSid?: string;
}

type PrimarySession = Pick<ReturnType<typeof import('../outer/auth').useOuterSession>, 'getToken' | 'getSessionId' | 'signIn'>;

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

async function beginLogin(primaryToken: string, parentSid: string): Promise<Session> {
  const app = await registration();
  const { access_token: token } = await postJson<{ access_token: string }>(
    '/rinspace/auth/mobile/inner-session', app, primaryToken,
  );
  if (!token) throw new Error('Missing inner-world session');
  try {
    const account = await request<Account>(accountPath, {}, token);
    await SecureStore.setItemAsync(tokenKey, JSON.stringify({ token, app, parentSid }), storageOptions);
    return { token, account, app, parentSid };
  } catch (error) {
    await revoke(app, token).catch(() => undefined);
    throw error;
  }
}

export function useInnerSession(primary: PrimarySession) {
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
      const stored = saved.startsWith('{')
        ? JSON.parse(saved) as Pick<Session, 'token' | 'app' | 'parentSid'> : { token: saved };
      setSession({ ...stored, account: await request<Account>(accountPath, {}, stored.token) });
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

  async function signIn(interactive = true) {
    if (operation.current) return false;
    operation.current = true;
    setBusy('login');
    setError(null);
    try {
      let token = await primary.getToken();
      if (!token && interactive && await primary.signIn()) token = await primary.getToken();
      const parentSid = primary.getSessionId();
      if (!token || !parentSid) return false;
      if (!interactive && session?.parentSid === parentSid) return true;
      const next = await beginLogin(token, parentSid);
      if (primary.getSessionId() !== parentSid) {
        if (next.app) await revoke(next.app, next.token).catch(() => undefined);
        await SecureStore.deleteItemAsync(tokenKey, storageOptions);
        return false;
      }
      setSession(next);
      if (session?.app && !session.parentSid) await revoke(session.app, session.token).catch(() => undefined);
      return true;
    } catch {
      setError('login');
      return false;
    } finally {
      operation.current = false;
      setBusy(null);
    }
  }

  async function signOut(parentRevoked = false) {
    if (operation.current || (!session && !parentRevoked)) return false;
    operation.current = true;
    setBusy('logout');
    setError(null);
    try {
      const legacy = parentRevoked || session?.app ? null : await SecureStore.getItemAsync(legacyRegistrationKey, storageOptions);
      if (!parentRevoked && session && (session.app || legacy)) await revoke(session.app ?? JSON.parse(legacy!) as AppRegistration, session.token);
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
