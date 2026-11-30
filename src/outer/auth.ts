import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState } from 'react';

import { ApiError, postJson, request } from '../inner/api';
import { siteOrigin } from '../navigation';

const clientId = 'rinspace-mobile-app';
const scope = 'outer-world';
const redirectUri = 'com.rinspace.app://identity';
const consentPath = '/local-client/authorize';
const api = '/api/identity/v1/native';
const key = 'rinspace.outer.auth.v1';
const storage = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

interface Credentials {
  issuer: string;
  clientId: string;
  scope: string;
  sid: string;
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
}

interface StoredSession {
  credentials: Credentials;
  rotationId?: string;
}

interface Identity {
  user: { id: string; role: string; displayName?: string };
}

function validate(credentials: Credentials) {
  if (credentials.issuer !== siteOrigin || credentials.clientId !== clientId || credentials.scope !== scope
    || !/^rin_at_[A-Za-z0-9_-]{43}$/.test(credentials.accessToken)
    || !/^rin_rf_[A-Za-z0-9_-]{43}$/.test(credentials.refreshToken)
    || !Number.isFinite(Date.parse(credentials.accessExpiresAt))) throw new Error('Unexpected identity credentials');
  return credentials;
}

export function useOuterSession() {
  const stored = useRef<StoredSession | undefined>(undefined);
  const operation = useRef<Promise<string | undefined> | undefined>(undefined);
  const [token, setToken] = useState<string>();
  const [user, setUser] = useState<Identity['user']>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<'unavailable' | 'failed'>();

  async function save(next: StoredSession) {
    await SecureStore.setItemAsync(key, JSON.stringify(next), storage);
    stored.current = next;
  }

  async function accept(credentials: Credentials) {
    const { user: identity } = await request<Identity>(`${api}/session`, {}, credentials.accessToken);
    await save({ credentials });
    setUser(identity);
    setToken(credentials.accessToken);
    return credentials.accessToken;
  }

  function getToken() {
    if (operation.current) return operation.current;
    const run = async () => {
      const current = stored.current;
      if (!current) return undefined;
      try {
        if (!current.rotationId && Date.parse(current.credentials.accessExpiresAt) > Date.now() + 30_000) return current.credentials.accessToken;
        const rotationId = current.rotationId ?? Crypto.randomUUID();
        await save({ ...current, rotationId });
        const next = validate(await postJson<Credentials>(`${api}/refresh`, {
          clientId, sid: current.credentials.sid, refreshToken: current.credentials.refreshToken, requestId: rotationId,
        }));
        await save({ credentials: next });
        setToken(next.accessToken);
        return next.accessToken;
      } catch (reason) {
        if (reason instanceof ApiError && reason.status === 401) {
          stored.current = undefined;
          setToken(undefined);
          setUser(undefined);
          await SecureStore.deleteItemAsync(key, storage);
        }
        throw reason;
      }
    };
    operation.current = run().finally(() => { operation.current = undefined; });
    return operation.current;
  }

  useEffect(() => {
    void (async () => {
      try {
        const saved = await SecureStore.getItemAsync(key, storage);
        if (!saved) return;
        const session = JSON.parse(saved) as StoredSession;
        validate(session.credentials);
        stored.current = session;
        const access = await getToken();
        if (!access) return;
        const { user: identity } = await request<Identity>(`${api}/session`, {}, access);
        setUser(identity);
        setToken(access);
      } catch {
        setError('failed');
      } finally {
        setBusy(false);
      }
    })();
  }, []);

  async function signIn() {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const config = await request<{ issuer: string; mobileClientId?: string; consentEndpoint: string }>(`${api}/config`);
      if (config.issuer !== siteOrigin || config.mobileClientId !== clientId || config.consentEndpoint !== `${siteOrigin}${consentPath}`) {
        setError('unavailable');
        return 'unavailable' as const;
      }
      const state = Crypto.randomUUID() + Crypto.randomUUID();
      const verifier = Crypto.randomUUID() + Crypto.randomUUID();
      const challenge = (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 }))
        .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
      const query = new URLSearchParams({ clientId, responseType: 'code', scope, redirectUri, state, codeChallenge: challenge, codeChallengeMethod: 'S256' });
      const result = await WebBrowser.openAuthSessionAsync(`${siteOrigin}${consentPath}?${query}`, redirectUri);
      if (result.type !== 'success') return;
      const callback = new URL(result.url);
      if (callback.protocol !== 'com.rinspace.app:' || callback.host !== 'identity' || callback.pathname
        || callback.username || callback.password || callback.hash || callback.searchParams.has('error')) return;
      for (const field of ['code', 'state', 'iss']) {
        if (callback.searchParams.getAll(field).length !== 1) throw new Error('Invalid callback');
      }
      if (callback.searchParams.get('state') !== state || callback.searchParams.get('iss') !== siteOrigin) throw new Error('Invalid callback state');
      const code = callback.searchParams.get('code');
      if (!code || !/^rin_nc_[A-Za-z0-9_-]{43}$/.test(code)) throw new Error('Invalid authorization code');
      const credentials = validate(await postJson<Credentials>(`${api}/token`, {
        grantType: 'authorization_code', clientId, code, redirectUri, codeVerifier: verifier, requestId: Crypto.randomUUID(),
      }));
      await accept(credentials);
    } catch (reason) {
      const unavailable = reason instanceof ApiError && [404, 503].includes(reason.status);
      setError(unavailable ? 'unavailable' : 'failed');
      if (unavailable) return 'unavailable' as const;
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (busy || !stored.current) return;
    setBusy(true);
    setError(undefined);
    try {
      if (operation.current) await operation.current;
      const current = stored.current?.credentials;
      if (current) await postJson(`${api}/logout`, { clientId, sid: current.sid, refreshToken: current.refreshToken, requestId: Crypto.randomUUID() });
      await SecureStore.deleteItemAsync(key, storage);
      stored.current = undefined;
      setToken(undefined);
      setUser(undefined);
    } catch {
      setError('failed');
    } finally {
      setBusy(false);
    }
  }

  return { token, user, busy, error, signIn, signOut, getToken };
}
