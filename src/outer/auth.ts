import { outerToken } from '../inner/qaReplyFixture';

export function useOuterSession() {
  return {
    user: { id: '990009', role: 'member', displayName: 'Outer reader' },
    token: outerToken as string | undefined,
    busy: false,
    error: undefined as 'unavailable' | 'failed' | undefined,
    getToken: async () => outerToken,
    signIn: async () => {},
    signOut: async () => {},
  };
}
