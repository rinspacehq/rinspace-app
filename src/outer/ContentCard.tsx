import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps } from 'react';
import { Image, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { t, usePalette } from '../inner/ui';
import { contentUrl, fromSite } from './api';
import type { PublicEntry } from './api';

const types: Record<string, [string, string]> = {
  blog: ['a', t('文章', 'Article')],
  article: ['a', t('文章', 'Article')],
  book: ['b', t('书籍', 'Book')],
  question: ['q', t('问题', 'Question')],
  forum: ['d', t('讨论', 'Discussion')],
  discussion: ['d', t('讨论', 'Discussion')],
  announcement: ['!', t('公告', 'Announcement')],
  status: ['s', t('动态', 'Update')],
};
const count = new Intl.NumberFormat();
const clock = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function itemTime(item: PublicEntry) {
  for (const raw of [item.contentUpdatedAt, item.publishedAt, item.updatedAt, item.createdAt]) {
    const time = Date.parse(raw ?? '');
    if (Number.isFinite(time)) return clock.format(time);
  }
  return '';
}

export function ContentCard({ item, open, openTag }: {
  item: PublicEntry;
  open: () => void;
  openTag: (id: string, title: string) => void;
}) {
  const palette = usePalette();
  const book = item.type === 'book';
  const cover = item.coverUrl ? fromSite(item.coverUrl) : undefined;
  const avatar = item.authorAvatar ? fromSite(item.authorAvatar) : undefined;
  const [symbol, type] = types[item.type] ?? types.blog;
  const title = book ? item.book?.bookTitle || item.title : item.title;
  const author = item.author?.trim();
  const initials = Array.from(author ?? '').slice(0, 2).join('').toUpperCase();
  const tags = item.tag_items?.length ? item.tag_items.map(tag => ({
    id: String(tag.tag_id), label: tag.display_name || tag.slug_name,
  })) : (item.tags ?? []).map(label => ({ id: undefined, label }));
  const time = itemTime(item);
  const pages = item.book?.numberOfPages;
  const bookDetail = [item.book?.seriesTitle,
    pages && pages > 0 ? t(`${count.format(pages)} 页`, `${count.format(pages)} pages`) : null].filter(Boolean).join(' · ');
  const rating = item.bookRating;
  const score = rating?.reviewCount && rating.averageScore != null
    ? t(`${count.format(rating.averageScore)} 分`, `${count.format(rating.averageScore)} points`)
    : t('暂无评分', 'Unrated');
  const coverStyle = [styles.cover, book ? styles.bookCover : styles.articleCover, { backgroundColor: palette.background, borderColor: palette.line }];
  const artwork = cover ? <Image testID={book ? 'rinspace-book-cover' : 'rinspace-article-cover'}
    accessibilityIgnoresInvertColors source={{ uri: cover }} resizeMode="cover" style={coverStyle} /> :
    <View style={coverStyle}><Feather name="book" size={25} color={palette.secondary} /></View>;

  return <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.line }]}>
    <View style={book ? styles.bookLead : undefined}>
      {book && <Pressable accessible={false} onPress={open}>{artwork}</Pressable>}
      <View style={styles.main}>
        <View style={styles.topline}>
          <View style={[styles.typeMark, { backgroundColor: palette.text }]}><Text style={[styles.typeGlyph, { color: palette.surface }]}>{symbol}</Text></View>
          <Text numberOfLines={1} style={[styles.category, { color: palette.secondary }]}>{type}</Text>
          <View style={styles.tags}>
            {tags.slice(0, 3).map(({ id, label }, index) => {
              const chip = <Text numberOfLines={1} style={[styles.chip, {
                color: palette.secondary, backgroundColor: palette.background,
              }]}>{label}</Text>;
              return id ? <Pressable key={`${id}:${index}`} accessibilityRole="link" onPress={() => openTag(id, label)}
                style={styles.tagTouch}>{chip}</Pressable> :
                <View key={`${label}:${index}`} style={styles.tagTouch}>{chip}</View>;
            })}
          </View>
          {time ? <Text numberOfLines={1} style={[styles.time, { color: palette.secondary }]}>{time}</Text> : null}
        </View>
        <Pressable testID={`rinspace-outer-content-${item.id}`} accessibilityRole="button" accessibilityLabel={title}
          onPress={open} style={({ pressed }) => [styles.lead, { opacity: pressed ? 0.7 : 1 }]}>
          <Text numberOfLines={book ? 3 : 4} style={[styles.title, { color: palette.text }]}>{title}</Text>
          {author ? <View style={styles.author}>
              {avatar ? <Image source={{ uri: avatar }} style={styles.avatar} /> :
                <View style={[styles.avatar, styles.initial, { backgroundColor: palette.background }]}>
                  <Text style={{ color: palette.accent, fontSize: 9, fontWeight: '700' }}>{initials}</Text>
                </View>}
              <Text numberOfLines={1} style={[styles.authorName, { color: palette.text }]}>{author}</Text>
            </View> : null}
          {book && bookDetail ? <Text numberOfLines={1} style={{ color: palette.secondary }}>{bookDetail}</Text> : null}
          {item.excerpt ? <Text numberOfLines={book ? 4 : 5} style={[styles.excerpt, { color: palette.secondary }]}>{item.excerpt}</Text> : null}
          {!book && cover && artwork}
        </Pressable>
      </View>
    </View>
    <View style={[styles.footer, { borderColor: palette.line }]}>
      <View style={styles.reads}>
        {book && <Text style={{ color: palette.accent, fontSize: 12, fontWeight: '600' }}>{score}</Text>}
        <Text style={{ color: palette.secondary, fontSize: 11 }}>{t(`${count.format(item.readCount ?? 0)} 阅读`, `${count.format(item.readCount ?? 0)} reads`)}</Text>
      </View>
      <View style={styles.metrics}>
        {book && <Metric icon="star" label={t('评分人数', 'Ratings')} value={rating?.reviewCount} />}
        <Metric icon="heart" label={t('喜欢', 'Likes')} value={item.likeCount} />
        <Metric icon="bookmark" label={t('收藏', 'Bookmarks')} value={item.favoriteCount} />
        <Metric icon="message-circle" label={t('评论', 'Comments')} value={item.commentCount} />
        <Pressable accessibilityRole="button" onPress={() => { void Share.share({ message: `${title}\n${contentUrl(item)}` }).catch(() => undefined); }}
          style={styles.share}>
          <Metric icon="share-2" label={t('分享', 'Share')} value={item.shareCount} />
        </Pressable>
      </View>
    </View>
  </View>;
}

function Metric({ icon, label, value = 0 }: {
  icon: ComponentProps<typeof Feather>['name'];
  label: string;
  value?: number;
}) {
  const { secondary } = usePalette();
  return <View accessible accessibilityLabel={`${label} ${count.format(value)}`} style={styles.metric}>
    <Feather name={icon} size={14} color={secondary} />
    <Text style={{ color: secondary, fontSize: 11 }}>{count.format(value)}</Text>
  </View>;
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 8, marginBottom: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 14 },
  lead: { gap: 7 },
  bookLead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  main: { flex: 1, minWidth: 0, gap: 7 },
  topline: { flexDirection: 'row', gap: 6, alignItems: 'center', minHeight: 27 },
  typeMark: { width: 23, height: 23, alignItems: 'center', justifyContent: 'center' },
  typeGlyph: { fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif', fontSize: 13, fontWeight: '700' },
  category: { fontSize: 11, fontWeight: '600' },
  tags: { flex: 1, flexDirection: 'row', minWidth: 0, gap: 4, overflow: 'hidden' },
  tagTouch: { flexShrink: 1, minWidth: 0, justifyContent: 'center', minHeight: 27 },
  chip: { fontSize: 11, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 4 },
  time: { fontSize: 10.5, flexShrink: 0, fontVariant: ['tabular-nums'] },
  title: { fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif', fontSize: 19, fontWeight: '600', lineHeight: 25 },
  author: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  authorName: { flex: 1, fontSize: 14, fontWeight: '700' },
  avatar: { width: 21, height: 21, borderRadius: 11 },
  initial: { alignItems: 'center', justifyContent: 'center' },
  excerpt: { fontSize: 15.5, lineHeight: 25 },
  cover: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, justifyContent: 'center', alignItems: 'center' },
  articleCover: { width: '58%', maxWidth: 252, aspectRatio: 16 / 9, alignSelf: 'flex-start', marginTop: 3, marginBottom: 3 },
  bookCover: { width: 76, aspectRatio: 2 / 3 },
  footer: { marginTop: 12, paddingTop: 5, minHeight: 46, borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 8 },
  reads: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  metrics: { flexDirection: 'row', alignItems: 'center', marginStart: 'auto', gap: 6 },
  metric: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  share: { minHeight: 40, minWidth: 38, alignItems: 'center', justifyContent: 'center' },
});
