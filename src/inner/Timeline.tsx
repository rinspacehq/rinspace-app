import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReactElement } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { readPublicCache, writePublicCache } from '../publicCache';
import { ApiError, followingResumeBound, mergeStatuses, timeline } from './api';
import type { StatusFeed, Status } from './api';
import type { OpenPhotos } from './photos';
import { Post } from './Post';
import { Feedback, t, usePalette } from './ui';

export function Timeline({ active, feed, token, onOpen, onReply, onLink, onPhotos, posted, accountId, requireAccount, reauthenticate, header, bottomSpace }: {
  active: boolean;
  header?: ReactElement;
  bottomSpace?: number;
  feed: StatusFeed;
  token?: string;
  onOpen: (id: string) => void;
  onReply: (status: Status) => void;
  onLink: (url: string) => void;
  onPhotos: OpenPhotos;
  posted?: Status;
  accountId?: string;
  requireAccount: () => void;
  reauthenticate: () => void;
}) {
  const palette = usePalette();
  const [items, setItems] = useState<Status[]>([]);
  const [loading, setLoading] = useState<'replace' | 'append' | null>('replace');
  const [failure, setFailure] = useState<'replace' | 'append' | 'login' | null>(null);
  const [resumed, setResumed] = useState(false);
  const positionKey = token && accountId && feed === 'following' ? `@rinspace/following-position/${accountId}` : undefined;
  const list = useRef<FlatList<Status>>(null);
  const tracking = useRef({ active, positionKey, resumed, loading });
  useEffect(() => { tracking.current = { active, positionKey, resumed, loading }; });
  const lastPosition = useRef<{ key: string; id: string }>(undefined);
  const viewability = useRef({ itemVisiblePercentThreshold: 15, minimumViewTime: 300 }).current;
  const remember = useRef(({ viewableItems }: { viewableItems: { item: Status; index?: number | null }[] }) => {
    const { active, positionKey, resumed, loading } = tracking.current;
    if (!active || !positionKey || loading === 'replace') return;
    const top = viewableItems[0];
    if (!top || typeof top.index !== 'number') return;
    const id = top.index === 0 && !resumed ? '' : top.item.id;
    if (lastPosition.current?.key === positionKey && lastPosition.current.id === id) return;
    lastPosition.current = { key: positionKey, id };
    void AsyncStorage.setItem(positionKey, id).catch(() => undefined);
  }).current;
  const cursor = useRef<string | undefined>(undefined);
  const offset = useRef(0);
  const more = useRef(true);
  const current = useRef<AbortController | null>(null);
  const cacheKey = typeof feed === 'string' ? `inner-feed:${feed}` : feed.kind === 'profile'
    ? `inner-profile:${feed.id}:${feed.view}` : `inner-topic:${feed.name}`;
  const initialized = useRef(false);

  const load = useCallback(async (mode: 'replace' | 'append', restore = false) => {
    if (mode === 'append' && (current.current || !more.current || !cursor.current)) return;
    current.current?.abort();
    const request = new AbortController();
    current.current = request;
    setLoading(mode);
    setFailure(null);
    try {
      const canCache = !token && feed !== 'following';
      if (mode === 'replace' && !cursor.current && canCache) {
        const saved = await readPublicCache<Status[]>(cacheKey);
        if (request.signal.aborted) return;
        if (saved) setItems(saved);
      }
      const saved = restore && positionKey ? await AsyncStorage.getItem(positionKey).catch(() => null) : null;
      if (request.signal.aborted) return;
      const bound = followingResumeBound(saved);
      let resumedPage = bound ? await timeline(feed, bound, request.signal, token) : undefined;
      if (!resumedPage?.length) resumedPage = undefined;
      const page = resumedPage ?? await timeline(feed, mode === 'append' ? cursor.current : undefined, request.signal, token);
      if (request.signal.aborted) return;
      if (mode === 'replace') setResumed(Boolean(resumedPage));
      offset.current = (mode === 'replace' ? 0 : offset.current) + page.length;
      const next = feed === 'trending' ? String(offset.current) : page.at(-1)?.id;
      more.current = page.length > 0 && next !== (mode === 'append' ? cursor.current : undefined);
      cursor.current = next;
      if (canCache && mode === 'replace') {
        const visible = page.filter(status => status.visibility === 'public' && (!status.reblog || status.reblog.visibility === 'public'));
        void writePublicCache(cacheKey, visible);
      }
      setItems(previous => mergeStatuses(mode === 'append' ? previous : [], page));
    } catch (error) {
      if (!request.signal.aborted) {
        console.warn('[Rinspace] Timeline failed', typeof feed === 'string' ? feed : feed.kind, error instanceof Error ? error.message : 'Unknown error');
        setFailure(error instanceof ApiError && error.status === 401 && token ? 'login' : mode);
      }
    } finally {
      if (current.current === request) {
        current.current = null;
        setLoading(null);
      }
    }
  }, [cacheKey, feed, positionKey, token]);

  useEffect(() => {
    if (active && !initialized.current) {
      initialized.current = true;
      void load('replace', true);
    }
  }, [active, load]);

  useEffect(() => () => {
    current.current?.abort();
    current.current = null;
    initialized.current = false;
  }, [load]);

  useEffect(() => {
    if (posted && (feed === 'following' || (feed === 'live' && posted.visibility === 'public'))) {
      setItems(previous => mergeStatuses([posted], previous));
    }
  }, [feed, posted]);

  return (
    <View style={[StyleSheet.absoluteFill, !active && styles.hidden]} pointerEvents={active ? 'auto' : 'none'} importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}>
      <FlatList
        ref={list}
        data={items}
        contentContainerStyle={bottomSpace ? { paddingBottom: bottomSpace } : undefined}
        ListHeaderComponent={resumed ? <View style={[styles.resume, { borderBottomColor: palette.line, backgroundColor: palette.surface }]}>
          <Text style={{ color: palette.secondary, flex: 1 }}>{t('接着上次阅读', 'Continuing where you left off')}</Text>
          <Pressable accessibilityRole="button" style={styles.latest} testID="rinspace-following-latest" onPress={() => {
            list.current?.scrollToOffset({ offset: 0, animated: false });
            void load('replace');
          }}><Text style={{ color: palette.accent, fontWeight: '600' }}>{t('查看最新', 'See latest')}</Text></Pressable>
        </View> : header}
        keyExtractor={item => item.id}
        renderItem={({ item }) => <Post item={item} onOpen={onOpen} onReply={onReply} onLink={onLink} onPhotos={onPhotos} accountId={accountId} token={token} requireAccount={requireAccount} />}
        onRefresh={() => void load('replace')}
        viewabilityConfig={positionKey ? viewability : undefined}
        onViewableItemsChanged={positionKey ? remember : undefined}
        refreshing={loading === 'replace' && (items.length > 0 || Boolean(header)) && Boolean(current.current)}
        onEndReachedThreshold={0.4}
        onEndReached={() => { if (active && !failure) void load('append'); }}
        ListEmptyComponent={loading ? <Feedback loading /> : !failure ? <Feedback message={t('这里还没有推文', 'No posts yet')} /> : undefined}
        ListFooterComponent={failure || loading === 'append' ? <Feedback loading={!failure}
          message={failure ? failure === 'login' ? t('登录已失效，请重新登录', 'Sign in again to continue') : t('推文暂时加载不了', 'Couldn’t load posts') : undefined}
          retry={failure ? failure === 'login' ? reauthenticate : () => void load(failure) : undefined} /> : undefined}
        style={{ backgroundColor: palette.background }}
      />
    </View>
  );
}

export function FeedTabs<K extends string>({ tabs, selected, onSelect }: {
  tabs: { key: K; text: string }[];
  selected: K;
  onSelect: (feed: K) => void;
}) {
  const palette = usePalette();
  return (
    <View accessibilityRole="tablist" style={[styles.tabs, { borderBottomColor: palette.line }]}>
      {tabs.map(({ key, text }) => (
        <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: selected === key }}
          style={[styles.tab, { borderBottomColor: selected === key ? palette.accent : 'transparent' }]} onPress={() => onSelect(key)}>
          <Text style={{ color: selected === key ? palette.accent : palette.secondary, fontSize: 15, fontWeight: selected === key ? '600' : '400' }}>{text}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { opacity: 0 },
  resume: { borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  latest: { minHeight: 44, justifyContent: 'center' },
  tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 45, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2 },
});
