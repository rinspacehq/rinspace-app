import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { request } from '../inner/api';
import { Feedback, t, usePalette } from '../inner/ui';
import { ContentCard } from './Home';
import type { PublicEntry } from './api';

export type BrowseKind = 'books' | 'tags' | 'tag' | 'search';
type Row = { id: string; title: string; subtitle?: string; tag?: boolean; article?: PublicEntry };

interface Tag {
  tag_id: string | number;
  name: string;
  displayName?: string;
  postCount?: number;
}

interface SearchHit {
  id: string;
  objectType: string;
  title: string;
  author?: string;
  excerpt?: string;
}

async function browse(kind: BrowseKind, signal: AbortSignal, query: string, tagId?: string): Promise<Row[]> {
  if (kind === 'books' || kind === 'tag') {
    const path = kind === 'books' ? '/api/books?size=40' : `/api/content?tag_id=${encodeURIComponent(tagId ?? '')}&size=40`;
    const { items } = await request<{ items: PublicEntry[] }>(path, { signal });
    return items.map(item => ({ id: item.id, title: item.title, article: item }));
  }
  if (kind === 'tags') {
    const { items } = await request<{ items: Tag[] }>('/api/tags?limit=80', { signal });
    return items.map(item => ({ id: String(item.tag_id), title: item.displayName || item.name, subtitle: (item.postCount ?? 0).toString(), tag: true }));
  }
  const search = encodeURIComponent(query);
  const result = await request<{ items: SearchHit[] }>(`/api/search?q=${search}&size=40`, { signal });
  return result.items.filter(hit => ['article', 'blog', 'book', 'question', 'forum', 'announcement', 'status', 'discussion', 'tag'].includes(hit.objectType))
    .map(hit => ({ id: String(hit.id), title: hit.title, subtitle: [hit.author, hit.excerpt].filter(Boolean).join(' · '), tag: hit.objectType === 'tag' }));
}

export function Browse({ kind, tagId, open, openTag }: {
  kind: BrowseKind;
  tagId?: string;
  open: (id: string) => void;
  openTag: (id: string, title: string) => void;
}) {
  const palette = usePalette();
  const search = kind === 'search';
  const [input, setInput] = useState('');
  const [submitted, setSubmitted] = useState({ query: '', revision: 0 });
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(!search);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (search && !submitted.query) return;
    const abort = new AbortController();
    setLoading(true);
    setError(false);
    void browse(kind, abort.signal, submitted.query, tagId).then(result => {
      if (!abort.signal.aborted) setRows(result);
    }).catch(() => { if (!abort.signal.aborted) setError(true); }).finally(() => {
      if (!abort.signal.aborted) setLoading(false);
    });
    return () => abort.abort();
  }, [kind, search, submitted, tagId]);

  return (
    <View style={{ flex: 1 }}>
      {search && <TextInput style={[styles.search, { color: palette.text, borderColor: palette.line, backgroundColor: palette.surface }]}
        returnKeyType="search" autoFocus value={input} onChangeText={setInput} placeholder={t('搜索', 'Search')}
        placeholderTextColor={palette.secondary} accessibilityLabel={t('搜索词', 'Search query')}
        onSubmitEditing={() => {
          const query = input.trim().slice(0, 100);
          if (query) setSubmitted(value => ({ query, revision: value.revision + 1 }));
        }} />}
      <FlatList data={rows} keyExtractor={(item, index) => `${item.id}:${index}`} onRefresh={() => setSubmitted(value => ({ ...value, revision: value.revision + 1 }))}
        refreshing={loading && rows.length > 0} keyboardShouldPersistTaps="handled"
        ListEmptyComponent={!error ? <Feedback loading={loading} message={!loading && (!search || submitted.query) ? t('没有找到内容', 'No results') : undefined} /> : undefined}
        ListFooterComponent={error ? <Feedback message={t('暂时无法加载', 'Couldn’t load results')} retry={() => setSubmitted(value => ({ ...value, revision: value.revision + 1 }))} /> : undefined}
        renderItem={({ item }) => item.article ? <ContentCard item={item.article} open={() => open(item.id)} /> : (
          <Pressable accessibilityRole="button" onPress={() => item.tag ? openTag(item.id, item.title) : open(item.id)}
            style={[styles.row, { borderBottomColor: palette.line, backgroundColor: palette.surface }]}>
            <Text style={{ color: palette.text, fontSize: 17, lineHeight: 24, fontWeight: '600' }} numberOfLines={3}>{item.title || t('查看推文', 'Open post')}</Text>
            {item.subtitle && <Text style={{ color: palette.secondary }} numberOfLines={2}>{item.subtitle}</Text>}
          </Pressable>
        )} />
    </View>
  );
}

const styles = StyleSheet.create({
  search: { margin: 12, minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 13, fontSize: 16 },
  row: { paddingHorizontal: 16, paddingVertical: 12, minHeight: 56, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
});
