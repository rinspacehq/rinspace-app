import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { ApiError, mergeStatuses, timeline } from './api';
import type { Feed, Status } from './api';
import { Post } from './Post';
import { Feedback, t, usePalette } from './ui';

export function Timeline({ active, feed, token, onOpen, onReply, onLink, onPhoto, posted, reauthenticate }: {
  active: boolean;
  feed: Feed;
  token?: string;
  onOpen: (id: string) => void;
  onReply: (status: Status) => void;
  onLink: (url: string) => void;
  onPhoto: (url: string, description?: string) => void;
  posted?: Status;
  reauthenticate: () => void;
}) {
  const palette = usePalette();
  const [items, setItems] = useState<Status[]>([]);
  const [loading, setLoading] = useState<'replace' | 'append' | null>(null);
  const [failure, setFailure] = useState<'replace' | 'append' | 'login' | null>(null);
  const cursor = useRef<string | undefined>(undefined);
  const offset = useRef(0);
  const more = useRef(true);
  const current = useRef<AbortController | null>(null);
  const initialized = useRef(false);

  const load = useCallback(async (mode: 'replace' | 'append') => {
    if (mode === 'append' && (current.current || !more.current || !cursor.current)) return;
    current.current?.abort();
    const request = new AbortController();
    current.current = request;
    setLoading(mode);
    setFailure(null);
    try {
      const page = await timeline(feed, mode === 'append' ? cursor.current : undefined, request.signal, token);
      if (request.signal.aborted) return;
      offset.current = (mode === 'replace' ? 0 : offset.current) + page.length;
      const next = feed === 'trending' ? String(offset.current) : page.at(-1)?.id;
      more.current = page.length > 0 && next !== (mode === 'append' ? cursor.current : undefined);
      cursor.current = next;
      setItems(previous => mergeStatuses(mode === 'append' ? previous : [], page));
    } catch (error) {
      if (!request.signal.aborted) {
        console.warn('[Rinspace] Timeline failed', feed, error instanceof Error ? error.message : 'Unknown error');
        setFailure(error instanceof ApiError && error.status === 401 && token ? 'login' : mode);
      }
    } finally {
      if (current.current === request) {
        current.current = null;
        setLoading(null);
      }
    }
  }, [feed, token]);

  useEffect(() => {
    if (active && !initialized.current) {
      initialized.current = true;
      void load('replace');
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
        data={items}
        keyExtractor={item => item.id}
        renderItem={({ item }) => <Post item={item} onOpen={onOpen} onReply={onReply} onLink={onLink} onPhoto={onPhoto} />}
        onRefresh={() => void load('replace')}
        refreshing={items.length > 0 && loading === 'replace'}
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

export function FeedTabs({ tabs, selected, onSelect }: {
  tabs: { key: Feed; text: string }[];
  selected: Feed;
  onSelect: (feed: Feed) => void;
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
  tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 45, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2 },
});
