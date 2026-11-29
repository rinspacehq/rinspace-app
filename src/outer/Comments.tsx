import Feather from '@expo/vector-icons/Feather';
import { useHeaderHeight } from '@react-navigation/elements';
import { useFocusEffect } from '@react-navigation/native';
import MarkdownIt from 'markdown-it';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Keyboard, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ComponentProps, ComponentRef } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError, request } from '../inner/api';
import { PostText } from '../inner/PostText';
import { Action, Feedback, t, usePalette } from '../inner/ui';
import { siteOrigin } from '../navigation';
import { AuthorAvatar } from './AuthorAvatar';
import { useCommentSession } from './CommentSession';
import { commentPageSize, commentRequest, commentThreads } from './commentApi';
import type { CommentOrder, CommentPage, CommentRequest, CommentTarget, CommentVote, PublicationComment } from './commentApi';
import type { useOuterSession } from './auth';

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true });
const stickerNames = ['happy', 'confused', 'angry', 'love', 'cry', 'laugh', 'wow', 'sad', 'cry_alt', 'smile_alt', 'wow_alt', 'no'];
markdown.renderer.rules.text = (tokens, index) => markdown.utils.escapeHtml(tokens[index].content)
  .replace(/:rin_([a-z_]+):/g, (token: string, name: string) => {
    const sticker = stickerNames.indexOf(name);
    if (sticker < 0) return token;
    const filename = `${String(sticker + 1).padStart(2, '0')}_${name}.png`;
    return `<img src="${siteOrigin}/assets/rin-stickers/${filename}" alt="${name}">`;
  });

const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const orderOptions = [{ order: 'hot', label: t('热门', 'Popular') }, { order: 'newest', label: t('最新', 'Latest') }] as const;
type ComposerTarget = { mode: 'reply' | 'edit'; comment: PublicationComment };

export function Comments({ id, kind, title, authorUid, auth, onLink, signIn }: CommentTarget & {
  title: string; authorUid?: string; auth: ReturnType<typeof useOuterSession>;
  onLink: (url: string) => void; signIn: () => void;
}) {
  const palette = usePalette();
  const headerHeight = useHeaderHeight();
  const { browser, ready, failed, call, retry } = useCommentSession();
  const [browserViewer, setBrowserViewer] = useState<{ id: string } | null>();
  const [viewerError, setViewerError] = useState(false);
  const viewer = auth.user ?? browserViewer;
  const authRef = useRef(auth);
  authRef.current = auth;
  const [order, setOrder] = useState<CommentOrder>('hot');
  const [items, setItems] = useState<PublicationComment[]>([]);
  const threads = useMemo(() => commentThreads(items), [items]);
  const list = useRef<FlatList<(typeof threads)[number]>>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failedPage, setFailedPage] = useState<number>();
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [composer, setComposer] = useState<ComposerTarget>();
  const [draft, setDraft] = useState('');
  const drafts = useRef(new Map<string, string>());
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [error, setError] = useState<string>();
  const listRequest = useRef<AbortController | undefined>(undefined);
  const target = useMemo(() => ({ id, kind }), [id, kind]);

  useFocusEffect(useCallback(() => {
    if (!ready || auth.user) return;
    let active = true;
    setViewerError(false);
    void call<{ id: string } | null>({ action: 'viewer' }).then(account => {
      if (active) setBrowserViewer(account?.id ? account : null);
    }).catch(() => {
      if (active) setViewerError(true);
    });
    return () => { active = false; };
  }, [auth.user?.id, call, ready]));

  const authenticated = useCallback(async <T,>(operation: CommentRequest, signal?: AbortSignal): Promise<T> => {
    const access = await authRef.current.getToken();
    if (!access) return call<T>(operation);
    const { path, method, body } = commentRequest(operation);
    return request<T>(path, {
      method, signal, ...(body && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
    }, access);
  }, [call]);

  const load = useCallback(async (nextPage: number, nextOrder: CommentOrder) => {
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true);
    setFailedPage(undefined);
    try {
      const operation = { action: 'list', target, order: nextOrder, page: nextPage } as const;
      const publicPage = () => request<CommentPage>(commentRequest(operation).path, { signal: controller.signal });
      const result = viewer?.id
        ? await authenticated<CommentPage>(operation, controller.signal).catch(failure => {
          if (failure instanceof ApiError && failure.status === 401 && !controller.signal.aborted) {
            setBrowserViewer(null);
            return publicPage();
          }
          throw failure;
        })
        : await publicPage();
      if (controller.signal.aborted) return;
      setItems(current => {
        if (nextPage === 1) return result.items;
        const existing = new Set(current.map(item => item.id));
        return [...current, ...result.items.filter(item => !existing.has(item.id))];
      });
      setMore(result.items.filter(item => !item.parentId).length === commentPageSize);
      setPage(nextPage);
    } catch {
      if (!controller.signal.aborted) setFailedPage(nextPage);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [authenticated, target, viewer?.id]);

  useEffect(() => {
    void load(1, order);
    return () => listRequest.current?.abort();
  }, [load, order]);

  function chooseOrder(next: CommentOrder) {
    if (next === order || busy) return;
    setItems([]);
    setPage(0);
    setMore(false);
    setOrder(next);
  }

  const draftKey = (context?: ComposerTarget) => context ? `${context.mode}:${context.comment.id}` : 'new';
  function openComposer(mode: ComposerTarget['mode'], comment: PublicationComment) {
    drafts.current.set(draftKey(composer), draft);
    const next = { mode, comment };
    setComposer(next);
    setDraft(drafts.current.get(draftKey(next)) ?? (mode === 'edit' ? comment.body : ''));
    setError(undefined);
    input.current?.focus();
  }

  function resetComposer() {
    drafts.current.delete(draftKey(composer));
    setDraft(composer ? drafts.current.get('new') ?? '' : '');
    setComposer(undefined);
    setError(undefined);
  }

  async function mutate<T>(operation: CommentRequest, accept: (result: T) => void) {
    if (writing.current) return;
    if (!viewer) {
      signIn();
      return;
    }
    writing.current = true;
    setBusy(true);
    setError(undefined);
    try {
      accept(await authenticated<T>(operation));
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        setBrowserViewer(null);
        setError(t('登录已过期，请重新登录。草稿已保留。', 'Your session expired. Sign in again to use your draft.'));
      } else if (failure instanceof ApiError && failure.status === 400) {
        setError(t('服务器拒绝了这次操作，请检查内容后重试。', 'The server rejected the action. Check the comment and try again.'));
      } else if (failure instanceof ApiError && failure.status === 403) {
        setError(t('账户暂时无法执行此操作，请检查登录状态。', 'This action is unavailable. Check your account session.'));
      } else if (failure instanceof ApiError && failure.status === 429) {
        setError(t('操作过于频繁，请稍后再试。', 'Too many requests. Try again shortly.'));
      } else {
        setError(t('操作未确认，请刷新评论后再试。', 'Couldn’t confirm the action. Refresh comments before trying again.'));
      }
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  const body = draft.trim();
  const length = Array.from(body).length;
  const valid = length >= 2 && length <= 5000;
  function submit() {
    if (!valid) return;
    const edit = composer?.mode === 'edit' ? composer.comment : undefined;
    const reply = composer?.mode === 'reply' ? composer.comment : undefined;
    void mutate<PublicationComment>(edit
      ? { action: 'edit', id: edit.id, body }
      : { action: 'create', target, body, reply }, item => {
      listRequest.current?.abort();
      setLoading(false);
      setItems(current => edit
        ? current.map(comment => comment.id === item.id ? { ...comment, body: item.body } : comment)
        : reply ? [...current, item] : [item, ...current]);
      if (reply) setExpanded(current => new Set(current).add(reply.parentId || reply.id));
      if (!reply && !edit) list.current?.scrollToOffset({ offset: 0, animated: true });
      resetComposer();
      Keyboard.dismiss();
    });
  }

  function vote(item: PublicationComment, value: 1 | -1) {
    void mutate<CommentVote>({ action: 'vote', id: item.id, value, cancel: item.viewerVoteStatus === (value === 1 ? 'up' : 'down') }, result => {
      listRequest.current?.abort();
      setLoading(false);
      setItems(current => current.map(comment => comment.id === item.id ? {
        ...comment, upVoteCount: result.upVotes, downVoteCount: result.downVotes, viewerVoteStatus: result.voteStatus,
      } : comment));
    });
  }

  function manage(item: PublicationComment) {
    Alert.alert(t('管理评论', 'Manage comment'), undefined, [
      { text: t('取消', 'Cancel'), style: 'cancel' },
      { text: t('编辑', 'Edit'), onPress: () => openComposer('edit', item) },
      { text: t('删除', 'Delete'), style: 'destructive', onPress: () => {
        Alert.alert(t('删除这条评论？', 'Delete this comment?'), undefined, [
          { text: t('取消', 'Cancel'), style: 'cancel' },
          { text: t('删除', 'Delete'), style: 'destructive', onPress: () => {
            void mutate({ action: 'delete', id: item.id }, () => {
              if (composer?.comment.id === item.id || composer?.comment.parentId === item.id) resetComposer();
              void load(1, order);
            });
          } },
        ]);
      } },
    ]);
  }

  function commentRow(item: PublicationComment) {
    const own = Boolean(viewer?.id && item.authorUid === viewer.id);
    const profile = item.authorId || item.authorUid;
    const date = new Date(item.createdAt);
    return <View key={item.id} style={styles.comment}>
      <View style={styles.person}>
        <Pressable accessibilityRole={profile ? 'link' : undefined} disabled={!profile}
          onPress={() => profile && onLink(`${siteOrigin}/@${encodeURIComponent(profile)}`)} style={styles.byline}>
          <AuthorAvatar author={profile} name={item.author} url={item.authorAvatar} size={30} />
          <Text numberOfLines={1} style={[styles.author, { color: palette.text }]}>{item.author}</Text>
        </Pressable>
        {authorUid && authorUid === item.authorUid && <Text style={{ color: palette.accent }}>{t('作者', 'Author')}</Text>}
        {Number.isFinite(date.getTime()) && <Text style={[styles.meta, { color: palette.secondary }]}>{dateFormat.format(date)}</Text>}
        {own && <CommentAction icon="more-horizontal" label={t('管理评论', 'Manage comment')} onPress={() => manage(item)} disabled={busy} />}
      </View>
      <View style={styles.message}>
        {item.replyToAuthor ? <Text style={[styles.meta, { color: palette.secondary }]}>{t(`回复 @${item.replyToAuthor}`, `Reply to @${item.replyToAuthor}`)}</Text> : null}
        <PostText world="outer" html={markdown.render(item.body).trimEnd()} onLink={onLink} selectable style={styles.body} />
        <View style={styles.actions}>
          <CommentAction icon="message-circle" label={t('回复', 'Reply')} text={t('回复', 'Reply')} onPress={() => openComposer('reply', item)} disabled={busy} />
          <CommentAction icon="thumbs-up" label={t('赞同', 'Upvote')} text={String(item.upVoteCount ?? 0)} onPress={() => vote(item, 1)}
            selected={item.viewerVoteStatus === 'up'} disabled={busy} />
          <CommentAction icon="thumbs-down" label={t('反对', 'Downvote')} text={String(item.downVoteCount ?? 0)} onPress={() => vote(item, -1)}
            selected={item.viewerVoteStatus === 'down'} disabled={busy} />
        </View>
      </View>
    </View>;
  }

  return <SafeAreaView edges={['bottom', 'left', 'right']} style={[styles.screen, { backgroundColor: palette.background }]}>
    {browser}
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={styles.screen}>
      <View style={[styles.toolbar, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <Text numberOfLines={2} style={[styles.title, { color: palette.text }]}>{title}</Text>
        <View style={[styles.sort, { backgroundColor: palette.background }]}>
          {orderOptions.map(({ order: key, label }) => <Pressable key={key} accessibilityRole="button"
            accessibilityState={{ selected: order === key }} onPress={() => chooseOrder(key)} style={styles.sortButton}>
            <Text style={{ color: order === key ? palette.accent : palette.secondary, fontWeight: order === key ? '700' : '400' }}>{label}</Text>
          </Pressable>)}
        </View>
      </View>
      <FlatList ref={list} testID="rinspace-native-comments" data={threads} keyExtractor={item => String(item.root.id)}
        contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        onRefresh={() => { if (!writing.current) void load(1, order); }} refreshing={loading && !failedPage && items.length > 0}
        ListEmptyComponent={page === 0 && loading ? <Feedback loading /> : !failedPage ? <Feedback message={t('暂无评论', 'No comments yet')} /> : undefined}
        ListFooterComponent={failedPage ? <Feedback message={t('暂时无法加载评论', 'Couldn’t load comments')}
          retry={() => { void load(failedPage, order); }} /> : more ? <Action label={t('加载更多评论', 'More comments')}
            disabled={loading || busy} onPress={() => { void load(page + 1, order); }} /> : undefined}
        renderItem={({ item: { root, replies } }) => <View style={[styles.thread, { backgroundColor: palette.surface, borderColor: palette.line }]}>
          {commentRow(root)}
          {replies.length > 0 && <View style={[styles.replies, { borderColor: palette.line }]}>
            {(expanded.has(root.id) ? replies : replies.slice(0, 2)).map(commentRow)}
            {replies.length > 2 && <CommentAction icon={expanded.has(root.id) ? 'chevron-up' : 'chevron-down'}
              label={expanded.has(root.id) ? t('收起回复', 'Collapse replies') : t(`查看全部 ${replies.length} 条回复`, `View all ${replies.length} replies`)}
              text={expanded.has(root.id) ? t('收起回复', 'Collapse replies') : t(`查看全部 ${replies.length} 条回复`, `View all ${replies.length} replies`)}
              onPress={() => setExpanded(current => {
                const next = new Set(current);
                if (next.has(root.id)) next.delete(root.id);
                else next.add(root.id);
                return next;
              })} />}
          </View>}
        </View>} />
      <View style={[styles.footer, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        {error && <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>{error}</Text>}
        {(failed || viewerError) && !viewer && <Pressable accessibilityRole="button" onPress={() => {
          setViewerError(false);
          retry();
        }}><Text style={{ color: palette.accent }}>{t('账户连接失败，重试', 'Account unavailable. Retry')}</Text></Pressable>}
        {composer && <View style={styles.replyTarget}>
          <Text numberOfLines={1} style={{ color: palette.accent, flex: 1 }}>{composer.mode === 'edit'
            ? t('编辑评论', 'Edit comment') : t(`回复 @${composer.comment.author}`, `Reply to @${composer.comment.author}`)}</Text>
          <CommentAction icon="x" label={t('取消', 'Cancel')} onPress={resetComposer} disabled={busy} />
        </View>}
        <View style={styles.composeRow}>
          <TextInput ref={input} testID="rinspace-comment-input" multiline editable={!busy} value={draft} onChangeText={setDraft}
            accessibilityLabel={t('评论内容', 'Comment text')} placeholder={t('写评论…', 'Write a comment…')} placeholderTextColor={palette.secondary}
            style={[styles.input, { color: palette.text, borderColor: palette.line, backgroundColor: palette.background }]} />
          <Action label={!viewer ? t('登录', 'Sign in') : busy ? t('处理中…', 'Working…') : composer?.mode === 'edit' ? t('保存', 'Save') : t('发送', 'Send')}
            disabled={busy || (Boolean(viewer) && !valid)} onPress={viewer ? submit : () => { Keyboard.dismiss(); signIn(); }} />
        </View>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

function CommentAction({ icon, label, text, onPress, selected, disabled }: {
  icon: ComponentProps<typeof Feather>['name']; label: string; text?: string;
  onPress: () => void; selected?: boolean; disabled?: boolean;
}) {
  const palette = usePalette();
  const color = selected ? palette.accent : palette.secondary;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled }}
    onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.action,
      { backgroundColor: selected ? palette.background : 'transparent', opacity: pressed || disabled ? 0.6 : 1 }]}>
    <Feather name={icon} size={16} color={color} />
    {text !== undefined && <Text style={{ color, fontWeight: selected ? '700' : '400' }}>{text}</Text>}
  </Pressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  toolbar: { paddingHorizontal: 15, minHeight: 55, gap: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flex: 1, fontSize: 15, fontWeight: '600' },
  sort: { flexDirection: 'row', borderRadius: 18 },
  sortButton: { minHeight: 44, paddingHorizontal: 11, justifyContent: 'center' },
  list: { padding: 12, gap: 10, width: '100%', maxWidth: 750, alignSelf: 'center' },
  thread: { padding: 11, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
  comment: { gap: 4 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  byline: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1, minHeight: 44 },
  author: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  meta: { fontSize: 12 },
  message: { marginStart: 37, gap: 3 },
  body: { fontSize: 15, lineHeight: 22 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  action: { minWidth: 44, minHeight: 44, paddingHorizontal: 7, flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 8 },
  replies: { borderStartWidth: StyleSheet.hairlineWidth, marginStart: 14, paddingStart: 11, gap: 5 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, padding: 10, gap: 5 },
  composeRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  replyTarget: { flexDirection: 'row', alignItems: 'center', paddingStart: 6 },
  input: { flex: 1, minHeight: 44, maxHeight: 132, paddingVertical: 10, paddingHorizontal: 13, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, fontSize: 16 },
});
