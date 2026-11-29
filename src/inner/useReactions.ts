import { useSyncExternalStore } from 'react';

import { postJson, statusContent, statusPath } from './api';
import type { Status } from './api';

import { nextReaction } from './reactions';
import type { Reaction, Reactions } from './reactions';

const values = new Map<string, { reaction: Reactions; busy: boolean }>();
const observers = new Map<string, Set<() => void>>();

function subscribe(key: string, listener: () => void) {
  const group = observers.get(key) ?? new Set();
  group.add(listener);
  observers.set(key, group);
  return () => {
    group.delete(listener);
    if (!group.size) observers.delete(key);
  };
}

export function useReactions(status: Status, accountId?: string, token?: string) {
  const key = accountId ? `${accountId}:${status.id}` : '';
  const saved = useSyncExternalStore(listener => subscribe(key, listener), () => values.get(key));
  const notify = () => observers.get(key)?.forEach(listener => listener());

  async function toggle(action: Reaction) {
    if (!token || !key) return;
    const previous = values.get(key);
    if (previous?.busy) return;
    const { enabled, value } = nextReaction(previous?.reaction ?? status, action);
    values.set(key, { reaction: value, busy: true });
    notify();
    try {
      const result = statusContent(await postJson<Status>(`${statusPath(status.id)}/${enabled ? 'un' : ''}${action}`, {}, token));
      if (result.id !== status.id) throw new Error('Unexpected post reaction');
      values.set(key, { busy: false, reaction: {
        favourited: result.favourited, reblogged: result.reblogged, bookmarked: result.bookmarked,
        favourites_count: result.favourites_count, reblogs_count: result.reblogs_count,
      } });
      if (values.size > 300) {
        for (const [oldest, snapshot] of values) {
          if (oldest !== key && !snapshot.busy && !observers.has(oldest)) {
            values.delete(oldest);
            break;
          }
        }
      }
    } catch (error) {
      if (previous) values.set(key, previous);
      else values.delete(key);
      throw error;
    } finally {
      notify();
    }
  }

  return { reaction: saved?.reaction ?? status, busy: saved?.busy ?? false, toggle };
}
