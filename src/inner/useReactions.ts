import { useState, useSyncExternalStore } from 'react';

import { postJson, statusContent, statusPath } from './api';
import type { Status } from './api';

type Reaction = 'favourite' | 'reblog' | 'bookmark';
type Reactions = Pick<Status, 'favourited' | 'reblogged' | 'bookmarked' | 'favourites_count' | 'reblogs_count'>;
const values = new Map<string, Reactions>();
const observers = new Map<string, Set<() => void>>();
const pending = new Set<string>();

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
  const reaction = saved ?? status;
  const [busy, setBusy] = useState(false);

  async function toggle(action: Reaction) {
    if (!token || !key || pending.has(key)) return;
    pending.add(key);
    setBusy(true);
    const enabled = action === 'favourite' ? reaction.favourited : action === 'reblog' ? reaction.reblogged : reaction.bookmarked;
    try {
      const result = statusContent(await postJson<Status>(`${statusPath(status.id)}/${enabled ? 'un' : ''}${action}`, {}, token));
      if (result.id !== status.id) throw new Error('Unexpected post reaction');
      values.set(key, {
        favourited: result.favourited, reblogged: result.reblogged, bookmarked: result.bookmarked,
        favourites_count: result.favourites_count, reblogs_count: result.reblogs_count,
      });
      if (values.size > 300) {
        const oldest = values.keys().next().value;
        if (oldest !== undefined && oldest !== key) values.delete(oldest);
      }
      observers.get(key)?.forEach(notify => notify());
    } finally {
      pending.delete(key);
      setBusy(false);
    }
  }

  return { reaction, busy, toggle };
}
