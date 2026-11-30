import Feather from '@expo/vector-icons/Feather';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { ApiError, request, statusPath } from './api';
import type { Status } from './api';
import type { OpenPhotos } from './photos';
import { conversationRows } from './conversation';
import type { ConversationContext } from './conversation';
import { Post } from './Post';
import { Action, Feedback, t, usePalette } from './ui';

const emptyContext: ConversationContext = { ancestors: [], descendants: [] };

export function Thread({ id, token, accountId, requireAccount, reply, open, link, photos, posted, confirmation }: {
  id: string;
  token?: string;
  accountId?: string;
  requireAccount?: () => void;
  reply: (status: Status) => void;
  open: (id: string) => void;
  link: (url: string) => void;
  photos: OpenPhotos;
  posted?: readonly Status[];
  confirmation?: ReactNode;
}) {
  const palette = usePalette();
  const [status, setStatus] = useState<Status>();
  const [context, setContext] = useState(emptyContext);
  const [showEarlier, setShowEarlier] = useState(false);
  const [targetAttempt, setTargetAttempt] = useState(0);
  const [contextAttempt, setContextAttempt] = useState(0);
  const [targetError, setTargetError] = useState<number>();
  const [contextState, setContextState] = useState<'loading' | 'failed' | 'ready'>('loading');

  useEffect(() => {
    const abort = new AbortController();
    const options = { signal: abort.signal };
    setStatus(undefined);
    setTargetError(undefined);
    void request<Status>(statusPath(id), options, token).then(target => {
      if (!abort.signal.aborted) setStatus(target);
    }).catch(failure => {
      if (!abort.signal.aborted) setTargetError(failure instanceof ApiError ? failure.status : 0);
    });
    return () => abort.abort();
  }, [id, token, targetAttempt]);

  useEffect(() => {
    const abort = new AbortController();
    setContext(emptyContext);
    setShowEarlier(false);
    setContextState('loading');
    void request<ConversationContext>(`${statusPath(id)}/context`, { signal: abort.signal }, token).then(next => {
      if (abort.signal.aborted) return;
      setContext(next);
      setContextState('ready');
    }).catch(() => {
      if (!abort.signal.aborted) setContextState('failed');
    });
    return () => abort.abort();
  }, [id, token, contextAttempt]);

  const rows = useMemo(() => conversationRows(status, context, posted, showEarlier), [status, context, posted, showEarlier]);
  const earlier = Math.max(0, context.ancestors.length - 1);
  const unavailable = targetError === 404 || targetError === 403;

  return <View style={{ flex: 1 }}>
    <FlatList style={{ backgroundColor: palette.background }} data={rows} keyExtractor={({ post }) => post.id}
    contentContainerStyle={styles.thread}
    renderItem={({ item: { post, parent, indent } }) => {
      const current = post.id === id;
      return <View style={[styles.entry, indent > 0 && styles.nested, { borderColor: palette.line }]}
        testID={parent ? `rinspace-thread-reply-${post.id}` : undefined}>
        {parent && <Text numberOfLines={1} style={[styles.replyTo, { color: palette.secondary, backgroundColor: palette.surface }]}>
          {t('回复', 'Reply to')} @{parent.account.acct}
        </Text>}
        {current && <View testID="rinspace-thread-focused" style={[styles.marker, { backgroundColor: palette.accent }]} />}
        <Post item={post} detail={current} onOpen={open} onReply={reply} onLink={link} onPhotos={photos}
          token={token} accountId={accountId} requireAccount={requireAccount} />
      </View>;
    }}
    ListHeaderComponent={status && earlier > 0 && !showEarlier ? <View style={styles.earlier}>
      <Action label={t(`查看更早的 ${earlier} 条推文`, `Show ${earlier} earlier posts`)} onPress={() => setShowEarlier(true)} />
    </View> : undefined}
    ListEmptyComponent={targetError === undefined ? <Feedback loading /> : <Feedback
      message={unavailable ? t('这条推文已不可用', 'This post is unavailable') : t('暂时无法加载推文', 'Couldn’t load the post')}
      retry={unavailable ? undefined : () => {
        if (targetError === 401 && token) requireAccount?.();
        else setTargetAttempt(value => value + 1);
      }} />}
    ListFooterComponent={status && contextState === 'failed'
      ? <Feedback message={t('暂时无法加载上下文', 'Couldn’t load the conversation')} retry={() => setContextAttempt(value => value + 1)} />
      : status && contextState === 'loading' ? <Feedback loading /> : undefined} />
    {status && <View style={[styles.replyBar, { backgroundColor: palette.surface, borderTopColor: palette.line }]}>
      {confirmation}
      <Pressable accessibilityRole="button" accessibilityLabel={t(`回复 @${status.account.acct}`, `Reply to @${status.account.acct}`)}
        testID="rinspace-thread-reply-button" onPress={() => reply(status)}
        style={({ pressed }) => [styles.replyButton, { backgroundColor: palette.background, borderColor: palette.line, opacity: pressed ? 0.65 : 1 }]}>
        <Feather name="message-circle" size={17} color={palette.accent} />
        <Text numberOfLines={1} style={{ color: palette.secondary, fontSize: 15, flexShrink: 1 }}>{t('写回复…', 'Write a reply…')}</Text>
      </Pressable>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  thread: { width: '100%', maxWidth: 800, alignSelf: 'center', paddingBottom: 12 },
  entry: { borderBottomWidth: StyleSheet.hairlineWidth },
  nested: { marginStart: 19, borderStartWidth: 2 },
  replyTo: { paddingHorizontal: 14, paddingTop: 8, fontSize: 13 },
  marker: { height: 2 },
  earlier: { padding: 10 },
  replyBar: { paddingHorizontal: 12, paddingVertical: 6, gap: 6, borderTopWidth: StyleSheet.hairlineWidth },
  replyButton: { width: '100%', maxWidth: 760, alignSelf: 'center', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 22 },
});
