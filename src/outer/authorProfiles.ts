import { request } from '../inner/api.ts';
import { fromSite } from './api.ts';

const profiles = new Map<string, { avatar?: string; expires: number }>();
const pending = new Map<string, Promise<string | undefined>>();
const waiting: (() => void)[] = [];
let active = 0;

export function cachedAuthorAvatar(author: string) {
  const profile = profiles.get(author);
  return profile && profile.expires > Date.now() ? profile.avatar : undefined;
}

export function loadAuthorAvatar(author: string) {
  const cached = profiles.get(author);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.avatar);
  const existing = pending.get(author);
  if (existing) return existing;

  const result = new Promise<string | undefined>(resolve => {
    waiting.push(() => {
      active += 1;
      const query = new URLSearchParams({ username: author });
      void request<{ avatar?: string }>(`/api/personal/user/info?${query}`).then(profile => {
        const avatar = typeof profile?.avatar === 'string' && profile.avatar.trim() ? fromSite(profile.avatar) : undefined;
        profiles.delete(author);
        profiles.set(author, { avatar, expires: Date.now() + (avatar ? 30 * 60_000 : 5 * 60_000) });
        if (profiles.size > 160) {
          const oldest = profiles.keys().next().value;
          if (oldest) profiles.delete(oldest);
        }
        resolve(avatar);
      }).catch(() => resolve(undefined)).finally(() => {
        pending.delete(author);
        active -= 1;
        waiting.shift()?.();
      });
    });
  });
  pending.set(author, result);
  if (active < 2) waiting.shift()?.();
  return result;
}
