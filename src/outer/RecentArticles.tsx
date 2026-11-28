import AsyncStorage from '@react-native-async-storage/async-storage';
import Feather from '@expo/vector-icons/Feather';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Feedback, t, usePalette } from '../inner/ui';
import type { PublicDocument } from './api';

const key = '@rinspace/recent-articles/v1';
type RecentArticle = { id: string; title: string; author: string; visited: number };
let pending = Promise.resolve();

async function read(): Promise<RecentArticle[]> {
  try {
    const data: unknown = JSON.parse((await AsyncStorage.getItem(key)) ?? '[]');
    return Array.isArray(data) ? data.filter(item => typeof item?.id === 'string' && /^\d{1,20}$/.test(item.id)
      && typeof item.title === 'string' && typeof item.author === 'string' && Number.isFinite(item.visited)).slice(0, 30) : [];
  } catch {
    return [];
  }
}

export function recordRecentArticle(doc: PublicDocument) {
  if (doc.status !== 'published' || doc.publicationPending) return;
  const entry = { id: doc.id, title: doc.title, author: doc.author, visited: Date.now() };
  pending = pending.then(async () => {
    const remaining = (await read()).filter(item => item.id !== entry.id);
    await AsyncStorage.setItem(key, JSON.stringify([entry, ...remaining].slice(0, 30)));
  }).catch(() => undefined);
}

export function RecentArticles({ open }: { open: (id: string) => void }) {
  const palette = usePalette();
  const [articles, setArticles] = useState<RecentArticle[]>();
  useFocusEffect(useCallback(() => {
    let active = true;
    void pending.then(read).then(items => { if (active) setArticles(items); });
    return () => { active = false; };
  }, []));

  return <FlatList data={articles} style={{ backgroundColor: palette.background }}
    keyExtractor={item => item.id}
    ListEmptyComponent={<Feedback loading={!articles} message={articles ? t('打开一篇文章后，可在这里继续阅读', 'Articles you open will appear here') : undefined} />}
    renderItem={({ item }) => <Pressable testID={`rinspace-recent-${item.id}`} accessibilityRole="button" onPress={() => open(item.id)}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? palette.background : palette.surface, borderColor: palette.line }]}>
      <View style={styles.text}>
        <Text numberOfLines={2} style={{ color: palette.text, fontWeight: '600', fontSize: 17 }}>{item.title}</Text>
        <Text numberOfLines={1} style={{ color: palette.secondary }}>{[item.author, new Date(item.visited).toLocaleDateString()].filter(Boolean).join(' · ')}</Text>
      </View>
      <Feather name="chevron-right" size={18} color={palette.secondary} />
    </Pressable>} />;
}

const styles = StyleSheet.create({
  row: { minHeight: 58, padding: 16, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 10 },
  text: { flex: 1, gap: 4 },
});
