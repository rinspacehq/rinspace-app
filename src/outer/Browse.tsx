import Feather from '@expo/vector-icons/Feather';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { FlatList, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { request } from '../inner/api';
import { Feedback, IconButton, t, usePalette } from '../inner/ui';
import { ContentCard } from './ContentCard';
import { TagWiki } from './TagWiki';
import type { ResolvedTag } from './TagWiki';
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

export function Browse({ kind, tagId, open, openTag, leading, discovery, onLink }: {
  kind: BrowseKind;
  tagId?: string;
  leading?: ReactNode;
  discovery?: ReactNode;
  open: (id: string) => void;
  openTag: (id: string, title: string) => void;
  onLink?: (url: string) => void;
}) {
  const palette = usePalette();
  const search = kind === 'search';
  const [input, setInput] = useState('');
  const [submitted, setSubmitted] = useState({ query: '', revision: 0 });
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(!search);
  const [error, setError] = useState(false);
  const [resolved, setResolved] = useState<ResolvedTag>();
  const numericTagId = tagId && /^\d+$/.test(tagId) ? tagId : resolved?.lookup === tagId ? resolved?.id : undefined;
  const waitingForTag = kind === 'tag' && !numericTagId;
  const list = useRef<FlatList<Row>>(null);

  useEffect(() => {
    if ((search && !submitted.query) || waitingForTag) return;
    const abort = new AbortController();
    setLoading(true);
    setError(false);
    void browse(kind, abort.signal, submitted.query, numericTagId).then(result => {
      if (!abort.signal.aborted) setRows(result);
    }).catch(() => { if (!abort.signal.aborted) setError(true); }).finally(() => {
      if (!abort.signal.aborted) setLoading(false);
    });
    return () => abort.abort();
  }, [kind, numericTagId, search, submitted, waitingForTag]);

  function searchNow() {
    const query = input.trim().slice(0, 100);
    if (!query) return;
    Keyboard.dismiss();
    setSubmitted(value => ({ query, revision: value.revision + 1 }));
  }

  return (
    <View style={{ flex: 1 }} testID={`rinspace-outer-list-${kind}`}>
      {search && <View style={styles.searchBar}>
        {leading}
        <TextInput style={[styles.search, { color: palette.text, borderColor: palette.line, backgroundColor: palette.surface }]}
          returnKeyType="search" autoFocus={!leading} maxLength={100} value={input} onChangeText={setInput}
          placeholder={t('搜索文章、书籍、标签', 'Search articles, books and tags')}
          placeholderTextColor={palette.secondary} accessibilityLabel={t('搜索词', 'Search query')}
          onSubmitEditing={searchNow} />
        {submitted.query && <IconButton name="x" label={t('清除搜索', 'Clear search')}
          onPress={() => { setInput(''); setRows([]); setError(false); setSubmitted({ query: '', revision: 0 }); }} />}
        {leading && <IconButton name="search" filled label={t('搜索', 'Search')} disabled={!input.trim()} onPress={searchNow} />}
      </View>}
      {search && !submitted.query && discovery ? discovery :
      <FlatList ref={list} data={rows} keyExtractor={(item, index) => `${item.id}:${index}`} onRefresh={() => setSubmitted(value => ({ ...value, revision: value.revision + 1 }))}
        refreshing={loading && rows.length > 0} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={kind === 'tag' && tagId && onLink ? <TagWiki key={tagId} id={tagId} onLink={onLink}
          onResolved={setResolved} onLocalJump={offset => list.current?.scrollToOffset({ offset, animated: true })} /> : undefined}
        ListEmptyComponent={!error && !waitingForTag ? <Feedback loading={loading} message={!loading && (!search || submitted.query) ? t('没有找到内容', 'No results') : undefined} /> : undefined}
        ListFooterComponent={error ? <Feedback message={t('暂时无法加载', 'Couldn’t load results')} retry={() => setSubmitted(value => ({ ...value, revision: value.revision + 1 }))} /> : undefined}
        renderItem={({ item }) => item.article ? <ContentCard item={item.article} open={() => open(item.id)} openTag={openTag} /> : (
          <Pressable accessibilityRole="button" onPress={() => item.tag ? openTag(item.id, item.title) : open(item.id)}
            style={[styles.row, { borderBottomColor: palette.line, backgroundColor: palette.surface }]}>
            <Text style={{ color: palette.text, fontSize: 17, lineHeight: 24, fontWeight: '600' }} numberOfLines={3}>{item.title || t('查看推文', 'Open post')}</Text>
            {item.subtitle && <Text style={{ color: palette.secondary }} numberOfLines={2}>{item.subtitle}</Text>}
          </Pressable>
        )} />}
    </View>
  );
}

export function BrowseEntrypoints({ open }: { open: (kind: 'books' | 'tags' | 'graph') => void }) {
  const palette = usePalette();
  const items = [
    { key: 'books', label: t('书库', 'Library'), icon: 'book-open' },
    { key: 'tags', label: t('标签', 'Tags'), icon: 'tag' },
    { key: 'graph', label: t('知识图谱', 'Knowledge graph'), icon: 'share-2' },
  ] as const;
  return <View style={{ marginTop: 4, backgroundColor: palette.surface }}>
    {items.map(item => <Pressable key={item.key} accessibilityRole="button" testID={`rinspace-browse-${item.key}`}
      onPress={() => open(item.key)} style={({ pressed }) => [styles.entry, {
        borderColor: palette.line, backgroundColor: pressed ? palette.background : palette.surface,
      }]}>
      <Feather name={item.icon} color={palette.accent} size={20} />
      <Text style={{ color: palette.text, fontSize: 16, flex: 1 }}>{item.label}</Text>
      <Feather name="chevron-right" color={palette.secondary} size={18} />
    </Pressable>)}
  </View>;
}

const styles = StyleSheet.create({
  searchBar: { paddingHorizontal: 12, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 8 },
  entry: { paddingHorizontal: 16, minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  search: { flex: 1, minWidth: 0, minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 13, fontSize: 16 },
  row: { paddingHorizontal: 16, paddingVertical: 12, minHeight: 56, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
});
