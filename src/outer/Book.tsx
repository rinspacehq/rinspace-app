import AsyncStorage from '@react-native-async-storage/async-storage';
import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import {
  Image, Modal, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { StackNav } from '../inner/Screen';
import { ApiError } from '../inner/api';
import { Feedback, IconButton, t, usePalette } from '../inner/ui';
import { contentUrl, fromSite, outerBookPage, outerBookReviews, publicationPdfUrl, repositorySourceUrl } from './api';
import type { BookChapter, BookPage, BookReview, PublicDocument } from './api';
import { ArticleBody, markdownPreview } from './ArticleBody';
import type { BodyPositions } from './ArticleBody';
import { Byline, PublicationLink, Taxonomy } from './PublicationHeader';
import { writingTarget, uploadedBookDetails } from './writing';
import type { WritingTarget } from './writing';
import type { OpenTag } from './PublicationHeader';
import { articleOutline } from './reading';

const kinds: Record<string, string> = {
  original: t('原创书籍', 'Original book'), markdown: t('Markdown 书籍', 'Markdown book'),
  typst: t('Typst 书籍', 'Typst book'), external: t('外部书籍', 'External book'),
};

function sectionTitle(title: string) {
  return title.replace(/\\(?:textbf|textit|emph|textrm|texttt|textsf)\{([^{}]*)\}/g, '$1');
}

function ChapterRows({ chapters, open, current }: {
  chapters: BookChapter[]; open: (chapter: string) => void; current?: string;
}) {
  const palette = usePalette();
  const base = chapters.reduce((level, chapter) => Math.min(level, chapter.level), 6);
  return <>{chapters.map(chapter => <Pressable key={chapter.id} accessibilityRole="button"
    accessibilityState={{ selected: chapter.id === current }} onPress={() => open(chapter.id)}
    style={({ pressed }) => [styles.chapter, { paddingStart: 5 + Math.max(0, chapter.level - base) * 15,
      borderColor: palette.line, backgroundColor: pressed || chapter.id === current ? palette.background : palette.surface }]}>
    <Text style={{ flex: 1, color: palette.text, lineHeight: 22 }}>{sectionTitle(chapter.text)}</Text>
    <Feather name="chevron-right" size={16} color={palette.secondary} />
  </Pressable>)}</>;
}

export function BookDetail({ doc, accountId, edit, open, openComments, openTag, onLink, openOriginal, loading, refresh, savedCopy }: {
  accountId?: string; edit: (target: WritingTarget) => void;
  doc: PublicDocument; open: (chapter?: string) => void; openComments: () => void; openTag: OpenTag;
  onLink: (url: string) => void; openOriginal: (url: string) => void;
  loading: boolean; refresh: () => void; savedCopy: boolean;
}) {
  const palette = usePalette();
  const book = doc.book;
  const target = writingTarget(doc, accountId);
  const metadata = uploadedBookDetails(doc, accountId);
  const [chapterList, setChapterList] = useState<BookChapter[]>();
  const [reviewData, setReviewData] = useState<{ items: BookReview[]; rating: NonNullable<PublicDocument['bookRating']> }>();
  const [reviewError, setReviewError] = useState(false);
  const [reviewAttempt, setReviewAttempt] = useState(0);
  const [failedCover, setFailedCover] = useState<string>();
  const pdf = publicationPdfUrl(doc);
  const source = repositorySourceUrl(doc);
  const cover = doc.coverUrl ? fromSite(doc.coverUrl) : undefined;
  const title = book?.bookTitle || doc.title;
  const bookKind = book?.kind ? kinds[book.kind] : undefined;
  const directPDF = book?.pdfUrl ? fromSite(book.pdfUrl) : undefined;
  const edition = pdf || directPDF;
  const hasChapters = Boolean(chapterList?.length || book?.toc?.length);
  const rating = reviewData?.rating ?? doc.bookRating;
  const reviews = rating?.reviewCount ?? 0;
  const count = new Intl.NumberFormat().format(reviews);
  const introduction = [doc.searchDescription, doc.excerpt, doc.body]
    .find(text => text?.trim() && !/\[\[RIN_[A-Z_]+\]\]/.test(text));
  const introductionHtml = useMemo(() => introduction ? markdownPreview(introduction) : '', [introduction]);

  useEffect(() => {
    if (!book?.toc?.length) return;
    const operation = new AbortController();
    void outerBookPage(doc.id, operation.signal).then(result => {
      if (!operation.signal.aborted) setChapterList(result.toc);
    }).catch(() => undefined);
    return () => operation.abort();
  }, [book?.toc?.length, doc.id]);

  useEffect(() => {
    const operation = new AbortController();
    setReviewError(false);
    void outerBookReviews(doc.id, operation.signal).then(result => {
      if (!operation.signal.aborted) setReviewData(result);
    }).catch(() => { if (!operation.signal.aborted) setReviewError(true); });
    return () => operation.abort();
  }, [doc.id, reviewAttempt]);

  const facts = [
    [t('书名', 'Title'), title],
    [t('出版社', 'Publisher'), book?.publisher],
    [t('出版时间', 'Published'), book?.publicationDate],
    ['ISBN', book?.isbn],
    [t('页数', 'Pages'), book?.numberOfPages ? String(book.numberOfPages) : undefined],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));

  const card = { backgroundColor: palette.surface, borderColor: palette.line };
  const begin = () => {
    if (hasChapters) open();
    else if (edition) openOriginal(edition);
  };

  return <ScrollView style={{ backgroundColor: palette.background }} contentContainerStyle={styles.detail}
    refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />}>
    <View style={styles.page}>
      <View style={[styles.card, card]}>
        <Taxonomy doc={doc} openTag={openTag}>
          {target && <IconButton name="edit-2" label={t('编辑书籍', 'Edit book')} onPress={() => edit(target)} />}
          {metadata && <IconButton name="edit-2" label={t('编辑资料', 'Edit details')} onPress={() => openOriginal(metadata)} />}
          <IconButton name="share" label={t('分享', 'Share')} onPress={() => {
            void Share.share({ message: `${title}\n${contentUrl(doc)}` }).catch(() => undefined);
          }} />
        </Taxonomy>
        {cover && failedCover !== cover ? <Image source={{ uri: cover }} resizeMode="cover" onError={() => setFailedCover(cover)}
          style={[styles.cover, { borderColor: palette.line, backgroundColor: palette.background }]} /> :
          <View accessible={false} style={[styles.cover, styles.coverFallback, { borderColor: palette.line, backgroundColor: palette.background }]}>
            <Feather name="book" size={24} color={palette.accent} />
            <Text numberOfLines={4} style={{ color: palette.accent, fontWeight: '700', textAlign: 'center' }}>{title}</Text>
          </View>}
        {bookKind && <Text style={[styles.kind, { color: palette.accent, backgroundColor: palette.background }]}>{bookKind}</Text>}
        <Text testID="rinspace-native-book-title" accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{title}</Text>
        <Byline doc={doc} name={book?.authors?.join(' / ') || doc.author} onLink={onLink} />
        <View style={styles.rating}>
          <Text style={[styles.score, { color: palette.accent }]}>{reviews > 0 && rating?.averageScore
            ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(rating.averageScore) : t('暂无', '—')}</Text>
          <Text style={{ color: palette.secondary }}>{reviews > 0 && rating?.averageScore
            ? t(`${rating.averageScore / 2} / 5 星`, `${rating.averageScore / 2} / 5 stars`) : t('等待评分', 'Awaiting ratings')}</Text>
          <Text style={{ color: palette.secondary }}>{t(`${count} 条评价`, `${count} ratings`)}</Text>
        </View>
        {(hasChapters || edition) && <View style={styles.actions}>
          {hasChapters && pdf && <Pressable accessibilityRole="button" onPress={() => openOriginal(pdf)}
            style={({ pressed }) => [styles.readAction, { borderColor: palette.line,
              backgroundColor: pressed ? palette.background : palette.surface }]}>
            <Feather name="file-text" size={17} color={palette.accent} />
            <Text style={{ color: palette.accent, fontWeight: '700' }}>{t('查看 PDF', 'View PDF')}</Text>
          </Pressable>}
          <Pressable accessibilityRole="button" testID="rinspace-book-start" onPress={begin}
            style={({ pressed }) => [styles.readAction, { flex: 1, borderColor: palette.accent, backgroundColor: palette.accent, opacity: pressed ? 0.75 : 1 }]}>
            <Feather name="book-open" size={18} color={palette.onAccent} />
            <Text style={{ color: palette.onAccent, fontWeight: '700' }}>{t('开始阅读', 'Start reading')}</Text>
          </Pressable>
        </View>}
        <PublicationLink title={t('查看评论', 'View comments')} icon="message-square"
          testID="rinspace-book-comments" onPress={openComments} />
      </View>
      {savedCopy && <Feedback message={t('暂时无法更新，正在看本机副本', 'Couldn’t update. Showing the saved copy.')} retry={refresh} />}
      {introductionHtml ? <View style={[styles.card, card]}>
        <Text accessibilityRole="header" style={[styles.section, { color: palette.text }]}>{t('简介', 'Overview')}</Text>
        <ArticleBody html={introductionHtml} onLink={onLink} />
      </View> : null}
      {hasChapters && <View style={[styles.card, card]}>
        <Text accessibilityRole="header" style={[styles.section, { color: palette.text }]}>{t('目录', 'Contents')}</Text>
        {chapterList?.length ? <ChapterRows chapters={chapterList} open={open} /> :
          book?.toc?.map((chapter, index) => <Text key={index} style={{ color: palette.text, lineHeight: 24 }}>{sectionTitle(chapter.title)}</Text>)}
      </View>}
      <View style={[styles.card, card]}>
        <Text accessibilityRole="header" style={[styles.section, { color: palette.text }]}>{t('书目信息', 'Book information')}</Text>
        {facts.map(([label, value]) => <View key={label} style={styles.fact}>
          <Text style={{ color: palette.secondary }}>{label}</Text>
          <Text style={{ color: palette.text, flex: 1 }}>{value}</Text>
        </View>)}
        {source && <PublicationLink title={t('Gitea 源码', 'Gitea source')} icon="code" onPress={() => onLink(source)} />}
      </View>
      <View style={[styles.card, card]}>
        <Text accessibilityRole="header" style={[styles.section, { color: palette.text }]}>{t('评分与书评', 'Ratings and reviews')}</Text>
        {reviewError ? <Feedback message={t('暂时无法加载书评', 'Couldn’t load reviews')} retry={() => setReviewAttempt(attempt => attempt + 1)} /> :
          !reviewData ? <Feedback loading /> : reviewData.items.length ? reviewData.items.map(review =>
            <View key={review.id} style={[styles.review, { borderColor: palette.line }]}>
              <Text style={{ color: palette.text, fontWeight: '700' }}>{review.author} · {review.score / 2} / 5</Text>
              {review.body && <Text style={[styles.summary, { color: palette.text }]}>{review.body}</Text>}
            </View>) : <Text style={{ color: palette.secondary }}>{t('暂无书评', 'No reviews yet')}</Text>}
        <PublicationLink title={t('写书评', 'Write a review')} icon="star" onPress={() => openOriginal(`${contentUrl(doc)}#book-reviews`)} />
      </View>
    </View>
  </ScrollView>;
}

export function BookReader({ id, chapter: initial, navigation, onLink }: {
  id: string; chapter?: string; navigation: StackNav; onLink: (url: string) => void;
}) {
  const palette = usePalette();
  const storage = `@rinspace/book-chapter/v1/${id}`;
  const [chapter, setChapter] = useState<string | null>(initial ?? null);
  const [page, setPage] = useState<BookPage>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [directory, setDirectory] = useState(false);
  const [anchor, setAnchor] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const resumed = useRef(false);
  const jumped = useRef(false);

  useEffect(() => {
    if (initial) return;
    let active = true;
    void AsyncStorage.getItem(storage).catch(() => null).then(value => {
      if (active) {
        resumed.current = Boolean(value);
        setChapter(value || '');
      }
    });
    return () => { active = false; };
  }, [initial, storage]);

  useEffect(() => {
    if (chapter === null) return;
    const operation = new AbortController();
    setError(false);
    setBusy(true);
    void outerBookPage(id, operation.signal, chapter).then(result => {
      if (operation.signal.aborted) return;
      resumed.current = false;
      jumped.current = false;
      setPage(result);
      setAnchor(chapter);
      void AsyncStorage.setItem(storage, result.page.id).catch(() => undefined);
    }).catch(error => {
      if (operation.signal.aborted) return;
      if (resumed.current && error instanceof ApiError && error.status === 404) {
        resumed.current = false;
        setChapter('');
      } else setError(true);
    }).finally(() => { if (!operation.signal.aborted) setBusy(false); });
    return () => operation.abort();
  }, [attempt, chapter, id, storage]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: page?.post.book?.bookTitle || page?.post.title || t('阅读', 'Read'),
      headerRight: page?.toc.length ? () => <IconButton name="list" label={t('目录', 'Contents')} onPress={() => setDirectory(true)} /> : undefined,
    });
  }, [navigation, page]);

  const outline = useMemo(() => articleOutline(page?.page.html ?? ''), [page]);
  const moveToAnchor = useCallback((positions: BodyPositions) => {
    if (jumped.current || !anchor || anchor === page?.page.id) return;
    const target = positions.find(([index]) => outline.headings[index]?.id === anchor);
    if (!target) return;
    requestAnimationFrame(() => {
      if (jumped.current) return;
      jumped.current = true;
      scroll.current?.scrollTo({ y: target[1] + 12, animated: false });
    });
  }, [anchor, outline.headings, page?.page.id]);
  function select(section: string) {
    setDirectory(false);
    if (section !== chapter) {
      resumed.current = false;
      setChapter(section);
    }
  }
  if (!page) return <Feedback loading={!error} message={error ? t('暂时无法加载本章', 'Couldn’t load this chapter') : undefined}
    retry={error ? () => setAttempt(value => value + 1) : undefined} />;
  return <>
    <ScrollView key={page.page.id} ref={scroll} style={{ backgroundColor: palette.surface }} contentContainerStyle={styles.detail}>
      <View style={[styles.page, styles.reading]}>
        {busy ? <Feedback loading /> : error ? <Feedback message={t('暂时无法加载所选章节', 'Couldn’t load the selected chapter')}
          retry={() => setAttempt(value => value + 1)} /> : null}
        <Text accessibilityRole="header" testID="rinspace-native-book-chapter" style={[styles.title, { color: palette.text }]}>{sectionTitle(page.page.text)}</Text>
        {page.pageCount && page.pageIndex !== undefined ? <Text style={{ color: palette.secondary }}>{page.pageIndex + 1} / {page.pageCount}</Text> : null}
        <ArticleBody html={outline.html} onLink={onLink} onPositions={moveToAnchor}
          onLocalJump={y => scroll.current?.scrollTo({ y: y + 12, animated: true })} onAnchor={href => {
          try {
            const target = decodeURIComponent(href.slice(1));
            if (page.toc.some(item => item.id === target)) { select(target); return true; }
          } catch { /* Malformed document anchor. */ }
          return false;
        }} />
        <View style={styles.actions}>
          {[page.previous, page.next].map((item, index) => item && <Pressable key={item.id}
            accessibilityRole="button" onPress={() => select(item.id)} style={[styles.pageAction, { borderColor: palette.line }]}>
            <Text style={{ color: palette.secondary }}>{index === 0 ? t('上一章', 'Previous chapter') : t('下一章', 'Next chapter')}</Text>
            <Text style={{ color: palette.accent, fontWeight: '600' }}>{sectionTitle(item.text)}</Text>
          </Pressable>)}
        </View>
      </View>
    </ScrollView>
    <Modal visible={directory} animationType="slide" onRequestClose={() => setDirectory(false)}>
      <SafeAreaView accessibilityViewIsModal style={{ flex: 1, backgroundColor: palette.surface }}>
        <View style={[styles.directoryHeader, { borderColor: palette.line }]}>
          <Text accessibilityRole="header" style={[styles.section, { color: palette.text }]}>{t('目录', 'Contents')}</Text>
          <IconButton name="x" label={t('关闭目录', 'Close contents')} onPress={() => setDirectory(false)} />
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16 }}>
          <ChapterRows chapters={page.toc} current={page.page.id} open={select} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  detail: { alignItems: 'center', paddingHorizontal: 11, paddingTop: 12, paddingBottom: 26 },
  page: { width: '100%', maxWidth: 742, gap: 11 },
  card: { padding: 15, gap: 10, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  cover: { width: 116, height: 167, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  coverFallback: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, gap: 10 },
  kind: { alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 5, fontSize: 12, fontWeight: '700' },
  title: { fontSize: 29, lineHeight: 37, fontWeight: '700' },
  rating: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 8 },
  score: { fontSize: 25, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 9, flexWrap: 'wrap', alignItems: 'stretch' },
  readAction: { minHeight: 46, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 13, paddingVertical: 8, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth },
  pageAction: { flex: 1, minHeight: 52, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 10, gap: 4 },
  section: { fontSize: 16, fontWeight: '700' },
  summary: { fontSize: 16, lineHeight: 25 },
  fact: { flexDirection: 'row', gap: 12, alignItems: 'baseline' },
  chapter: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 44,
    paddingVertical: 8, paddingEnd: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  review: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 6, gap: 5 },
  reading: { paddingHorizontal: 6, paddingBottom: 16 },
  directoryHeader: { paddingHorizontal: 16, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth },
});
