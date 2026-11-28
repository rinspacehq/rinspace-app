import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Action, Feedback, IconButton, t, usePalette } from '../inner/ui';
import { readPublicCache, writePublicCache } from '../publicCache';
import { fromSite, outerFeed, pageSize } from './api';
import type { OuterMode, PublicEntry } from './api';

const modes: { value: OuterMode; name: string }[] = [
  { value: 'hot', name: t('热门', 'Popular') },
  { value: 'latest', name: t('最新', 'Latest') },
  { value: 'following', name: t('关注', 'Following') },
  { value: 'my', name: t('我的', 'Mine') },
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
      <FlatList data={items} keyExtractor={item => item.id} renderItem={({ item }) => <ContentCard item={item} open={() => open(item)} />}
        onRefresh={() => void load(true)} refreshing={busy && items.length > 0 && page.current > 0}
        onEndReached={() => { if (active && !failure) void load(false); }} onEndReachedThreshold={0.45}
        ListEmptyComponent={!failure ? <Feedback loading={busy} message={busy ? undefined : t('还没有内容', 'Nothing here yet')} /> : undefined}
        ListFooterComponent={failure ? <Feedback message={t('暂时无法更新，已保留当前内容', 'Couldn’t update. Your current view is still here.')}
          retry={() => void load(failure === 'first')} /> : undefined} />
    </View>
  );
}

export function OuterHome({ inner, open, article, account, signIn, navigate, token, visible, loginBusy, loginError }: {
  inner: () => void;
  open: (item: PublicEntry) => void;
  article: () => void;
  account: () => void;
  signIn: () => void;
  navigate: (path: string) => void;
  token?: string;
  visible: boolean;
  loginBusy: boolean;
  loginError?: string;
}) {
  const palette = usePalette();
  const [mode, setMode] = useState<OuterMode>('hot');
  const restricted = mode === 'following' || mode === 'my';
  const entries = [
    { name: t('社区流', 'Community'), path: '' },
    { name: t('标签', 'Tags'), path: '/tags' },
    { name: t('书库', 'Library'), path: '/books' },
    { name: t('知识图谱', 'Knowledge graph'), path: '/graph' },
  ];

  return (
    <SafeAreaView style={[styles.page, { backgroundColor: palette.background }]}>
      <View style={[styles.header, { borderBottomColor: palette.line }]}>
        <View style={styles.brand}>
          <Image source={require('../../assets/icon.png')} style={styles.logo} />
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.brandText, { color: palette.text }]}>{t('芥子环', 'Rinspace')}</Text>
        </View>
        <IconButton name="search" filled label={t('搜索', 'Search')} onPress={() => navigate('/search')} />
        <IconButton name="user" label={t('个人账户', 'Your account')} onPress={account} />
      </View>
      <View style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.line }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.entries}>
          {entries.map(entry => (
            <Pressable key={entry.name} accessibilityRole="tab" accessibilityState={{ selected: !entry.path }} style={styles.tab}
              onPress={entry.path ? () => navigate(entry.path) : undefined}>
              <Text style={{ color: entry.path ? palette.secondary : palette.accent, fontWeight: entry.path ? '400' : '600' }}>{entry.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      <View accessibilityRole="tablist" style={[styles.modes, { borderBottomColor: palette.line }]}>
        {modes.map(item => (
          <Pressable key={item.value} accessibilityRole="tab" accessibilityState={{ selected: item.value === mode }}
            style={[styles.tab, styles.mode, { borderBottomColor: item.value === mode ? palette.accent : 'transparent' }]}
            onPress={() => setMode(item.value)}>
            <Text numberOfLines={1} style={{ color: item.value === mode ? palette.accent : palette.secondary }}>{item.name}</Text>
          </Pressable>
        ))}
      </View>
      {loginError && <Text accessibilityLiveRegion="polite" style={[styles.loginError, { color: palette.secondary, borderColor: palette.line }]}>
        {loginError === 'unavailable' ? t('手机账户授权尚未开放，可通过右侧栏打开网页账户', 'Mobile sign-in is unavailable. Open your web account from the drawer.') : t('账户暂时无法连接', 'Couldn’t connect to your account')}
      </Text>}
      <View style={styles.page}>
        {modes.map(item => (token || item.value === 'hot' || item.value === 'latest') &&
          <Stream key={item.value} mode={item.value} active={visible && mode === item.value}
            token={item.value === 'hot' || item.value === 'latest' ? undefined : token} open={open} />)}
        {restricted && !token && <View>
          <Feedback message={t('登录后查看这部分内容', 'Sign in to view this feed')} />
          <Action label={t('登录', 'Sign in')} disabled={loginBusy} onPress={signIn} />
        </View>}
      </View>
      <View style={[styles.toolbar, { borderTopColor: palette.line }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('翻到里世界', 'Flip to the inner world')} onPress={inner} style={styles.world}>
          <Feather name="layers" size={18} color={palette.text} />
          <Text style={{ color: palette.text, fontWeight: '600' }}>{t('里世界', 'Inner world')}</Text>
        </Pressable>
        <Action label={t('写文章', 'Write article')} onPress={article} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  hidden: { opacity: 0 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 54, gap: 7, paddingHorizontal: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  brand: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
  logo: { width: 31, height: 31, borderRadius: 16 },
  brandText: { flexShrink: 1, fontSize: 21, fontWeight: '700' },
  entries: { flexGrow: 1, justifyContent: 'space-around' },
  tab: { paddingHorizontal: 9, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  modes: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  mode: { flex: 1, borderBottomWidth: 2 },
  card: { flexDirection: 'row-reverse', gap: 12, paddingHorizontal: 15, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, alignItems: 'flex-start' },
  cardBody: { flex: 1, gap: 5 },
  cardTitle: { fontSize: 19, lineHeight: 25, fontWeight: '700' },
  excerpt: { fontSize: 15, lineHeight: 21 },
  hint: { fontSize: 12 },
  cover: { width: 71, height: 88, borderRadius: 6, marginTop: 3 },
  loginError: { paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  toolbar: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 7, paddingHorizontal: 13, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  world: { minHeight: 44, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
