import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { FeedPicker, PageHeader } from '../shell/layout';

import { Action, Feedback, t, usePalette } from '../inner/ui';
import { readPublicCache, writePublicCache } from '../publicCache';
import { outerFeed, pageSize } from './api';
import type { OuterMode, PublicEntry } from './api';
import { ContentCard } from './ContentCard';

const modes: { key: OuterMode; text: string }[] = [
  { key: 'hot', text: t('热门', 'Popular') },
  { key: 'latest', text: t('最新', 'Latest') },
  { key: 'following', text: t('关注', 'Following') },
  { key: 'my', text: t('我的', 'Mine') },
];

function Stream({ mode, active, token, open, openTag }: {
  mode: OuterMode; active: boolean; token?: string; open: (item: PublicEntry) => void;
  openTag: (id: string, title: string) => void;
}) {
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
      <FlatList data={items} contentContainerStyle={styles.stream} keyExtractor={item => item.id} renderItem={({ item }) => <ContentCard item={item} open={() => open(item)} openTag={openTag} />}
        onRefresh={() => void load(true)} refreshing={busy && items.length > 0 && page.current > 0}
        onEndReached={() => { if (active && !failure) void load(false); }} onEndReachedThreshold={0.45}
        ListEmptyComponent={!failure ? <Feedback loading={busy} message={busy ? undefined : t('还没有内容', 'Nothing here yet')} /> : undefined}
        ListFooterComponent={failure ? <Feedback message={t('暂时无法更新，已保留当前内容', 'Couldn’t update. Your current view is still here.')}
          retry={() => void load(failure === 'first')} /> : undefined} />
    </View>
  );
}

export function OuterHome({ open, openTag, leading, account, signIn, token, visible, loginBusy, loginError }: {
  open: (item: PublicEntry) => void;
  openTag: (id: string, title: string) => void;
  leading: ReactNode;
  account: ReactNode;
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
      <PageHeader leading={leading}>
        <FeedPicker options={modes} value={mode} select={setMode} />
        {account}
      </PageHeader>
      {loginError && <Text accessibilityLiveRegion="polite" style={[styles.loginError, { color: palette.secondary, borderColor: palette.line }]}>
        {loginError === 'unavailable' ? t('手机账户授权尚未开放，可通过侧栏打开网页账户', 'Mobile sign-in is unavailable. Open your web account from the drawer.') : t('账户暂时无法连接', 'Couldn’t connect to your account')}
      </Text>}
      <View style={styles.page}>
        {modes.map(item => (token || item.key === 'hot' || item.key === 'latest') &&
          <Stream key={item.key} mode={item.key} active={visible && mode === item.key}
            token={item.key === 'hot' || item.key === 'latest' ? undefined : token} open={open} openTag={openTag} />)}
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
  stream: { paddingTop: 8, paddingBottom: 76 },
  hidden: { opacity: 0 },
  loginError: { paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
});
