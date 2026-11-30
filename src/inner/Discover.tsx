import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { request, secureUrl } from './api';
import { Action, Feedback, t, usePalette } from './ui';

interface TrendingTag {
  name: string;
}

interface TrendingLink {
  url: string;
  title: string;
  provider_name: string;
}

type DiscoveryRow = { title: string; detail?: string } & ({ topic: string } | { url: string });

export type DiscoveryMode = 'topics' | 'news';

export function Discover({ mode, active, openTopic, openTrending }: {
  mode: DiscoveryMode; active: boolean; openTopic: (name: string) => void; openTrending: () => void;
}) {
  const palette = usePalette();
  const [rows, setRows] = useState<DiscoveryRow[]>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(() => setAttempt(value => value + 1), []);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setLoading(true);
    setFailed(false);
    void (async () => {
      try {
        const next: DiscoveryRow[] = [];
        if (mode === 'topics') {
          const tags = await request<TrendingTag[]>('/api/v1/trends/tags?limit=20', options);
          for (const tag of tags) next.push({ topic: tag.name, title: `#${tag.name}` });
        } else {
          const links = await request<TrendingLink[]>('/api/v1/trends/links?limit=20', options);
          for (const link of links) {
            const url = secureUrl(link.url);
            if (url) next.push({ url, title: link.title || url, detail: link.provider_name || new URL(url).hostname });
          }
        }
        if (!controller.signal.aborted) setRows(next);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [active, attempt, mode]);

  const [linkError, setLinkError] = useState(false);
  return (
    <View style={[StyleSheet.absoluteFill, !active && styles.hidden]} pointerEvents={active ? 'auto' : 'none'}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}>
      <FlatList data={rows} keyExtractor={item => 'topic' in item ? item.topic : item.url} refreshing={Boolean(rows && loading)}
        onRefresh={refresh}
        renderItem={({ item }) => <Pressable accessibilityRole={'topic' in item ? 'button' : 'link'}
          onPress={() => {
            if ('topic' in item) openTopic(item.topic);
            else {
              setLinkError(false);
              void Linking.openURL(item.url).catch(() => setLinkError(true));
            }
          }}
          style={({ pressed }) => [styles.row, { borderBottomColor: palette.line, backgroundColor: pressed ? palette.background : palette.surface }]}>
          <View style={styles.text}>
            <Text numberOfLines={3} style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>{item.title}</Text>
            {item.detail ? <Text numberOfLines={1} style={{ color: palette.secondary }}>{item.detail}</Text> : null}
          </View>
          <Feather name={'topic' in item ? 'chevron-right' : 'external-link'} size={18} color={palette.secondary} />
        </Pressable>}
        ListEmptyComponent={failed ? undefined : loading ? <Feedback loading /> : <View style={styles.empty}>
          <Feedback message={mode === 'topics' ? t('暂无热门话题', 'No trending topics') : t('暂无热门新闻', 'No trending news')} />
          <Action label={t('查看热门推文', 'View trending posts')} onPress={openTrending} />
        </View>}
        ListFooterComponent={failed ? <Feedback message={t('暂时无法加载，请重试', 'Couldn’t load this list')} retry={refresh} /> :
          linkError ? <Feedback message={t('无法打开链接', 'Couldn’t open link')} /> : undefined} />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { opacity: 0 },
  row: { minHeight: 56, gap: 14, padding: 16, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center' },
  text: { flex: 1, gap: 4 },
  empty: { alignItems: 'center' },
});
