import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';

import { mergeStatuses, request, statusPath } from './api';
import type { Status } from './api';
import { Post } from './Post';
import { Action, Feedback, t } from './ui';

interface Context {
  ancestors: Status[];
  descendants: Status[];
}

export function Thread({ id, token, accountId, requireAccount, reply, open, link, photo, posted }: {
  id: string;
  token?: string;
  accountId?: string;
  requireAccount?: () => void;
  reply: (status: Status) => void;
  open: (id: string) => void;
  link: (url: string) => void;
  photo: (url: string, description?: string) => void;
  posted?: Status;
}) {
  const [status, setStatus] = useState<Status>();
  const [context, setContext] = useState<Context>({ ancestors: [], descendants: [] });
  const [showAncestors, setShowAncestors] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    const options = { signal: abort.signal };
    setError(false);
    const load = async () => {
      try {
        const target = await request<Status>(statusPath(id), options, token);
        if (abort.signal.aborted) return;
        setStatus(target);
        const next = await request<Context>(`${statusPath(id)}/context`, options, token);
        if (!abort.signal.aborted) setContext(next);
      } catch {
        if (!abort.signal.aborted) setError(true);
      }
    };
    void load();
    return () => abort.abort();
  }, [id, token, attempt]);

  const items = mergeStatuses(
    status ? [...(showAncestors ? context.ancestors : []), status, ...context.descendants] : [],
    posted ? [posted] : [],
  );
  return (
    <FlatList
      key={id}
      data={items}
      keyExtractor={item => item.id}
      renderItem={({ item }) => <Post item={item} detail={item.id === id} onOpen={item.id === id ? undefined : open} onReply={reply} onLink={link} onPhoto={photo} token={token} accountId={accountId} requireAccount={requireAccount} />}
      ListHeaderComponent={context.ancestors.length > 0 && !showAncestors ? (
        <View style={{ padding: 12 }}>
          <Action label={t('查看上文', 'Show earlier posts')} onPress={() => setShowAncestors(true)} />
        </View>
      ) : undefined}
      ListEmptyComponent={!error ? <Feedback loading /> : undefined}
      ListFooterComponent={error ? <Feedback message={t('暂时无法加载会话', 'Couldn’t load the conversation')} retry={() => setAttempt(attempt + 1)} /> : undefined}
    />
  );
}
