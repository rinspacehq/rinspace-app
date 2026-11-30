// Isolated screenshot build. No real account or credential is used.
import { fixtureAccount, fixtureToken } from './notificationFixture';

type AuthAction = 'restore' | 'login' | 'logout' | null;
const session = {
  session: { token: fixtureToken, account: fixtureAccount },
  busy: null as AuthAction, error: null as AuthAction,
  restore: async () => undefined, signIn: async () => false, signOut: async () => false,
};

export function useInnerSession() {
  return session;
}

export type InnerSession = ReturnType<typeof useInnerSession>;
