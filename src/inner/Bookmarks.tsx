import { useEffect, useState } from 'react';
import { FlatList } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

import { mergeStatuses, request } from './api';
import type { Status } from './api';
import type { OpenPhotos } from './photos';
import { Post } from './Post';
import { Feedback, t } from './ui';

export function Bookmarks({ token, accountId, open, reply, link, photos }: {
  token: string;
  accountId: string;
  open: (id: string) => void;
  reply: (status: Status) => void;
  link: (url: string) => void;
  photos: OpenPhotos;
}) {
  const [items, setItems] = useState<Status[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const focused = useIsFocused();

  useEffect(() => {
    if (!focused) return;
    const operation = new AbortController();
    setBusy(true);
    setError(false);
    void request<Status[]>('/api/v1/bookmarks?limit=40', { signal: operation.signal }, token).then(result => {
      if (!operation.signal.aborted) setItems(mergeStatuses([], result));
    }).catch(() => {
      if (!operation.signal.aborted) setError(true);
    }).finally(() => {
      if (!operation.signal.aborted) setBusy(false);
    });
    return () => { operation.abort(); };
  }, [attempt, focused, token]);

  return (
    <FlatList data={items} keyExtractor={item => item.id}
      onRefresh={() => setAttempt(attempt + 1)} refreshing={busy && items.length > 0}
      renderItem={({ item }) => <Post item={item} onOpen={open} onReply={reply} onLink={link} onPhotos={photos} token={token} accountId={accountId} />}
      ListEmptyComponent={!error ? <Feedback loading={busy} message={busy ? undefined : t('还没有收藏', 'No bookmarks yet')} /> : undefined}
      ListFooterComponent={error ? <Feedback message={t('暂时无法加载收藏', 'Couldn’t load bookmarks')} retry={() => setAttempt(attempt + 1)} /> : undefined} />
  );
}
