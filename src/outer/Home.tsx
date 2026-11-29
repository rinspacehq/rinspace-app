import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { FeedPicker, PageHeader } from '../shell/layout';

import { Action, Feedback, t, usePalette } from '../inner/ui';
import { readPublicCache, writePublicCache } from '../publicCache';
import { fromSite, outerFeed, pageSize } from './api';
import type { OuterMode, PublicEntry } from './api';

const modes: { key: OuterMode; text: string }[] = [
  { key: 'hot', text: t('热门', 'Popular') },
  { key: 'latest', text: t('最新', 'Latest') },
  { key: 'following', text: t('关注', 'Following') },
  { key: 'my', text: t('我的', 'Mine') },
];

export function ContentCard({ item, open }: { item: PublicEntry; open: () => void }) {
  const palette = usePalette();
  const cover = item.coverUrl ? fromSite(item.coverUrl) : undefined;
  const label = item.type === 'blog' ? t('文章', 'Article') : item.type === 'book' ? t('书籍', 'Book')
    : item.type === 'announcement' ? t('公告', 'Announcement') : t('讨论', 'Discussion');
  return (
    <Pressable testID={`rinspace-outer-content-${item.id}`} accessibilityRole="button" onPress={open}
      style={({ pressed }) => [styles.card, { borderBottomColor: palette.line, backgroundColor: pressed ? palette.background : palette.surface }]}>
      {cover && <Image accessibilityIgnoresInvertColors source={{ uri: cover }} style={[styles.cover, { backgroundColor: palette.background }]} />}
      <View style={styles.cardBody}>
        <Text style={[styles.hint, { color: palette.accent }]} numberOfLines={1}>{[label, ...(item.tags ?? []).slice(0, 2)].join(' · ')}</Text>
        <Text style={[styles.cardTitle, { color: palette.text }]} numberOfLines={3}>{item.title}</Text>
        <Text numberOfLines={1} style={{ color: palette.secondary }}>{item.author}</Text>
        {item.excerpt ? <Text numberOfLines={3} style={[styles.excerpt, { color: palette.text }]}>{item.excerpt}</Text> : null}
        <Text style={[styles.hint, { color: palette.secondary }]}>{t(`${item.readCount} 阅读`, `${item.readCount} reads`)}</Text>
      </View>
    </Pressable>
  );
}

function Stream({ mode, active, token, open }: { mode: OuterMode; active: boolean; token?: string; open: (item: PublicEntry) => void }) {
  const [items, setItems] = useState<PublicEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<'first' | 'next'>();
  const controller = useRef<AbortController | null>(null);
  const page = useRef(0);
  const end = useRef(false);
  const ready = useRef(false);
  const canCache = !token && (mode === 'hot' || mode === 'latest');
  const cacheKey = `outer-feed:${mode}`;

  const load = useCallback(async (replace: boolean) => {
    if (!replace && (controller.current || !page.current || end.current)) return;
    controller.current?.abort();
    const operation = new AbortController();
    controller.current = operation;
    setBusy(true);
    setFailure(undefined);
    const number = replace ? 1 : page.current + 1;
    try {
      if (replace && !page.current && canCache) {
        const cached = await readPublicCache<PublicEntry[]>(cacheKey);
        if (operation.signal.aborted) return;
        if (cached) setItems(cached);
      }
      const list = await outerFeed(mode, number, operation.signal, token);
      if (operation.signal.aborted) return;
      page.current = number;
      end.current = list.length < pageSize;
      setItems(current => replace ? list : [...new Map([...current, ...list].map(item => [item.id, item])).values()]);
      if (number === 1 && canCache) void writePublicCache(cacheKey, list);
    } catch {
      if (!operation.signal.aborted) setFailure(replace ? 'first' : 'next');
    } finally {
      if (controller.current === operation) {
        controller.current = null;
        setBusy(false);
      }
    }
  }, [cacheKey, canCache, mode, token]);

  useEffect(() => () => { controller.current?.abort(); ready.current = false; }, [load]);
  useEffect(() => {
    if (!active || ready.current) return;
    ready.current = true;
    void load(true);
  }, [active, load]);

  return (
    <View style={[StyleSheet.absoluteFill, !active && styles.hidden]} pointerEvents={active ? 'auto' : 'none'}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}>
      <FlatList data={items} contentContainerStyle={{ paddingBottom: 76 }} keyExtractor={item => item.id} renderItem={({ item }) => <ContentCard item={item} open={() => open(item)} />}
        onRefresh={() => void load(true)} refreshing={busy && items.length > 0 && page.current > 0}
        onEndReached={() => { if (active && !failure) void load(false); }} onEndReachedThreshold={0.45}
        ListEmptyComponent={!failure ? <Feedback loading={busy} message={busy ? undefined : t('还没有内容', 'Nothing here yet')} /> : undefined}
        ListFooterComponent={failure ? <Feedback message={t('暂时无法更新，已保留当前内容', 'Couldn’t update. Your current view is still here.')}
          retry={() => void load(failure === 'first')} /> : undefined} />
    </View>
  );
}

export function OuterHome({ open, leading, signIn, token, visible, loginBusy, loginError }: {
  open: (item: PublicEntry) => void;
  leading: ReactNode;
  signIn: () => void;
  token?: string;
  visible: boolean;
  loginBusy: boolean;
  loginError?: string;
}) {
  const palette = usePalette();
  const [mode, setMode] = useState<OuterMode>('hot');
  const restricted = mode === 'following' || mode === 'my';

  return (
    <View style={[styles.page, { backgroundColor: palette.background }]}>
      <PageHeader leading={leading} title={t('表世界', 'Outer world')}>
        <FeedPicker options={modes} value={mode} select={setMode} />
      </PageHeader>
      {loginError && <Text accessibilityLiveRegion="polite" style={[styles.loginError, { color: palette.secondary, borderColor: palette.line }]}>
        {loginError === 'unavailable' ? t('手机账户授权尚未开放，可通过侧栏打开网页账户', 'Mobile sign-in is unavailable. Open your web account from the drawer.') : t('账户暂时无法连接', 'Couldn’t connect to your account')}
      </Text>}
      <View style={styles.page}>
        {modes.map(item => (token || item.key === 'hot' || item.key === 'latest') &&
          <Stream key={item.key} mode={item.key} active={visible && mode === item.key}
            token={item.key === 'hot' || item.key === 'latest' ? undefined : token} open={open} />)}
        {restricted && !token && <View>
          <Feedback message={t('登录后查看这部分内容', 'Sign in to view this feed')} />
          <Action label={t('登录', 'Sign in')} disabled={loginBusy} onPress={signIn} />
        </View>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  hidden: { opacity: 0 },
  card: { flexDirection: 'row-reverse', gap: 12, paddingHorizontal: 15, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, alignItems: 'flex-start' },
  cardBody: { flex: 1, gap: 5 },
  cardTitle: { fontSize: 19, lineHeight: 25, fontWeight: '700' },
  excerpt: { fontSize: 15, lineHeight: 21 },
  hint: { fontSize: 12 },
  cover: { width: 71, height: 88, borderRadius: 6, marginTop: 3 },
  loginError: { paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
});
