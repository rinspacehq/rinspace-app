import { account, token } from './qaDailyFixture';

export function useInnerSession() {
  return {
    session: { account, token },
    busy: null as 'restore' | 'login' | 'logout' | null,
    error: null as 'restore' | 'login' | 'logout' | null,
    restore: async () => {},
    signIn: async () => true,
    signOut: async () => false,
  };
}

export type InnerSession = ReturnType<typeof useInnerSession>;
