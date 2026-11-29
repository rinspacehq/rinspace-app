import Feather from '@expo/vector-icons/Feather';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ReactNode } from 'react';

import { t, usePalette } from '../inner/ui';
import { siteOrigin } from '../navigation';
import { fromSite } from './api';
import type { PublicDocument } from './api';

export type OpenTag = (id: string, title: string) => void;

export function Taxonomy({ doc, openTag, children }: { doc: PublicDocument; openTag: OpenTag; children?: ReactNode }) {
  const palette = usePalette();
  const kind = doc.type === 'book' ? ['b', t('书籍', 'Book')] :
    doc.type === 'question' ? ['q', t('问题', 'Question')] :
    doc.type === 'forum' ? ['d', t('讨论', 'Discussion')] :
    doc.type === 'announcement' ? ['a', t('公告', 'Announcement')] : ['a', t('文章', 'Article')];
  return <View style={styles.taxonomy}>
    <View style={styles.tags}>
      <View style={[styles.typeIcon, { backgroundColor: palette.text }]}>
        <Text style={{ color: palette.surface, fontWeight: '800' }}>{kind[0]}</Text>
      </View>
      <Text style={{ color: palette.secondary, fontWeight: '700' }}>{kind[1]}</Text>
      {doc.tag_items?.length ? doc.tag_items.map(tag => {
        const title = tag.display_name || tag.slug_name;
        return <Pressable key={tag.tag_id} accessibilityRole="link" testID={`rinspace-publication-tag-${tag.tag_id}`}
          onPress={() => openTag(tag.tag_id, title)}
          style={({ pressed }) => [styles.tag, { borderColor: palette.line, backgroundColor: palette.background, opacity: pressed ? 0.65 : 1 }]}>
          <Text style={{ color: palette.accent, fontSize: 13, fontWeight: '600' }}>{title}</Text>
        </Pressable>;
      }) : doc.tags?.map(tag => <Text key={tag} style={[styles.tag, { color: palette.accent, borderColor: palette.line }]}>{tag}</Text>)}
    </View>
    {children}
  </View>;
}

export function Byline({ doc, onLink, showDate = false, name = doc.author }: {
  doc: PublicDocument; onLink: (url: string) => void; showDate?: boolean; name?: string;
}) {
  const palette = usePalette();
  const image = doc.authorAvatar ? fromSite(doc.authorAvatar) : undefined;
  const author = doc.authorId || doc.authorUid;
  const dateValue = doc.publishedAt || doc.createdAt;
  const date = dateValue ? new Date(dateValue) : undefined;
  const dateLabel = date && Number.isFinite(date.getTime()) ?
    new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date) : undefined;
  return <View style={styles.byline}>
    {name ? <Pressable accessibilityRole={author ? 'link' : undefined} disabled={!author} style={styles.person}
      onPress={() => author && onLink(`${siteOrigin}/@${encodeURIComponent(author)}`)}>
      {image ? <Image source={{ uri: image }} style={styles.avatar} /> :
        <View style={[styles.avatar, { backgroundColor: palette.background, alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={{ color: palette.secondary, fontSize: 12 }}>{Array.from(name)[0]}</Text>
        </View>}
      <Text style={{ color: palette.text, fontWeight: '600', flexShrink: 1 }}>{name}</Text>
    </Pressable> : null}
    {showDate && dateLabel ? <Text style={{ color: palette.secondary, fontSize: 13 }}>{dateLabel}</Text> : null}
  </View>;
}

export function PublicationLink({ title, icon, onPress }: {
  title: string; icon: 'file-text' | 'code' | 'message-square' | 'star'; onPress: () => void;
}) {
  const palette = usePalette();
  return <Pressable accessibilityRole="link" onPress={onPress}
    style={({ pressed }) => [styles.link, { backgroundColor: pressed ? palette.background : palette.surface, borderColor: palette.line }]}>
    <Feather name={icon} size={17} color={palette.accent} />
    <Text style={{ color: palette.accent, flex: 1, fontWeight: '600' }}>{title}</Text>
    <Feather name="chevron-right" size={17} color={palette.secondary} />
  </Pressable>;
}

const styles = StyleSheet.create({
  taxonomy: { flexDirection: 'row', alignItems: 'flex-start', minHeight: 37, gap: 5 },
  tags: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 3 },
  tag: { paddingHorizontal: 7, paddingVertical: 5, borderWidth: StyleSheet.hairlineWidth, borderRadius: 4 },
  typeIcon: { width: 23, height: 23, justifyContent: 'center', alignItems: 'center', borderRadius: 2 },
  byline: { minHeight: 33, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 9 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1, minHeight: 37 },
  avatar: { width: 27, height: 27, borderRadius: 14 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, minHeight: 47, borderTopWidth: StyleSheet.hairlineWidth },
});
