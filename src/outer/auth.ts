import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';

import { ApiError, postJson, request } from '../inner/api';
import { siteOrigin } from '../navigation';

const clientId = 'rinspace-mobile-app';
const scope = 'outer-world';
const api = '/api/identity/v1/native';
export const mobileLoginPath = `${api}/mobile`;
const deviceKey = 'rinspace.outer.device.v1';
const key = 'rinspace.outer.auth.v1';
const storage = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export interface MobileLoginConfig {
  issuer: string;
  clientId: string;
  scope: string;
  phoneVerificationClientId: string;
  passwordLoginEnabled: boolean;
}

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

export async function readMobileLoginConfig(signal?: AbortSignal) {
  const config = await request<MobileLoginConfig>(`${mobileLoginPath}/config`, { signal });
  if (config.issuer !== siteOrigin || config.clientId !== clientId || config.scope !== scope
    || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(config.phoneVerificationClientId)
    || typeof config.passwordLoginEnabled !== 'boolean') throw new Error('Unexpected mobile login configuration');
  return config;
}

export async function mobileDeviceId() {
  const saved = await SecureStore.getItemAsync(deviceKey, storage);
  if (saved) return saved;
  const id = Crypto.randomUUID();
  await SecureStore.setItemAsync(deviceKey, id, storage);
  return id;
}

export function useOuterSession() {
  const stored = useRef<StoredSession | undefined>(undefined);
  const operation = useRef<Promise<string | undefined> | undefined>(undefined);
  const [token, setToken] = useState<string>();
  const [user, setUser] = useState<Identity['user']>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<'failed'>();
  const [loginOpen, setLoginOpen] = useState(false);
  const login = useRef<{ result: Promise<boolean>; finish: (success: boolean) => void } | undefined>(undefined);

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

  async function completeLogin(method: 'sms' | 'password', proof: object) {
    const deviceId = await mobileDeviceId();
    const credentials = validate(await postJson<Credentials>(`${mobileLoginPath}/${method}`, {
      ...proof, deviceId, requestId: Crypto.randomUUID(),
    }));
    await accept(credentials);
    finishLogin(true);
  }

  function signIn() {
    if (stored.current && user) return Promise.resolve(true);
    if (login.current) return login.current.result;
    if (busy) return Promise.resolve(false);
    let finish!: (success: boolean) => void;
    const result = new Promise<boolean>(resolve => { finish = resolve; });
    login.current = { result, finish };
    setLoginOpen(true);
    return result;
  }

  function finishLogin(success: boolean) {
    login.current?.finish(success);
    login.current = undefined;
    setLoginOpen(false);
  }

  async function signOut() {
    if (busy || !stored.current) return false;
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
      return true;
    } catch {
      setError('failed');
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    token, user, busy, error, loginOpen, completeLogin, getToken, signOut, signIn,
    getSessionId: () => stored.current?.credentials.sid,
    closeLogin: () => finishLogin(false),
  };
}
