import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ComponentRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, Image, Modal, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { StackNav } from '../inner/Screen';
import { ApiError } from '../inner/api';
import { Feedback, IconButton, t, usePalette } from '../inner/ui';
import { readPublicCache, writePublicCache } from '../publicCache';
import { contentUrl, fromSite, outerDocument, publicationPdfUrl, repositorySourceUrl } from './api';
import type { PublicDocument } from './api';
import { recordRecentArticle } from './RecentArticles';
import { ArticleBody, articleHTML } from './ArticleBody';
import { BookDetail } from './Book';
import { Byline, PublicationLink, Taxonomy } from './PublicationHeader';
import type { OpenTag } from './PublicationHeader';
import { articleOutline, parseReadingPosition, positionAt, readingDestination, readingVersion } from './reading';
import type { Heading, ReadingPosition } from './reading';

export function Article({ id, navigation, onLink, accountId, edit, openOriginal, openTag }: {
  id: string; navigation: StackNav; onLink: (url: string) => void; openOriginal: (url: string) => void;
  accountId?: string; edit: (id: string) => void; openTag: OpenTag;
}) {
  const [doc, setDoc] = useState<PublicDocument>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<number>();
  const cacheKey = `public-article:${id}`;

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError(undefined);
    setDoc(current => current?.id === id ? current : undefined);
    void (async () => {
      try {
        const cached = await readPublicCache<PublicDocument>(cacheKey);
        if (abort.signal.aborted) return;
        if (cached) setDoc(cached);
        const latest = await outerDocument(id, abort.signal);
        if (abort.signal.aborted) return;
        setDoc(latest);
        if (latest.status === 'published' && !latest.publicationPending) void writePublicCache(cacheKey, latest);
        else void writePublicCache(cacheKey);
      } catch (failure) {
        if (abort.signal.aborted) return;
        const status = failure instanceof ApiError ? failure.status : 0;
        setError(status);
        if (status === 404 || status === 403) {
          setDoc(undefined);
          void writePublicCache(cacheKey);
        }
      } finally {
        if (!abort.signal.aborted) setLoading(false);
      }
    })();
    return () => abort.abort();
  }, [attempt, cacheKey, id]);

  useEffect(() => { if (doc) recordRecentArticle(doc); }, [doc]);
  useLayoutEffect(() => {
    if (doc) navigation.setOptions({ title: doc.type === 'book' ? t('书籍', 'Book') : t('阅读', 'Read') });
  }, [doc?.type, navigation]);

  const retry = () => setAttempt(previous => previous + 1);
  if (!doc) return <Feedback loading={loading} message={loading ? undefined : error === 404 ? t('找不到这篇内容', 'Content unavailable') : t('暂时无法打开内容', 'Couldn’t open content')}
    retry={!loading && error !== 404 ? retry : undefined} />;

  if (doc.type === 'book') return <BookDetail key={doc.id} doc={doc} onLink={onLink} openTag={openTag} openOriginal={openOriginal}
    open={chapter => navigation.push('BookReader', { id: doc.id, chapter })} loading={loading} refresh={retry} savedCopy={error !== undefined} />;

  return <ArticleReader key={doc.id} navigation={navigation} doc={doc} accountId={accountId} edit={edit} onLink={onLink} openOriginal={openOriginal} openTag={openTag}
    retry={retry} loading={loading} savedCopy={error !== undefined} />;
}

function ArticleReader({ doc, navigation, loading, savedCopy, retry, onLink, accountId, edit, openOriginal, openTag }: {
  openOriginal: (url: string) => void;
  navigation: StackNav;
  doc: PublicDocument;
  loading: boolean;
  savedCopy: boolean;
  retry: () => void;
  onLink: (url: string) => void;
  accountId?: string;
  edit: (id: string) => void;
  openTag: OpenTag;
}) {
  const palette = usePalette();
  const [directory, setDirectory] = useState(false);
  const [failedCover, setFailedCover] = useState<string>();
  const html = useMemo(() => doc.body ? articleHTML(doc.body) : '', [doc.body]);
  const outline = useMemo(() => articleOutline(html), [html]);
  const version = useMemo(() => readingVersion(html, doc.publicVersion), [doc.publicVersion, html]);
  const storage = `@rinspace/article-position/v1/${doc.id}`;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const article = useRef<ComponentRef<typeof View>>(null);
  const views = useRef(new Map<number, ComponentRef<typeof View>>());
  const offsets = useRef(new Map<string, number>());
  const size = useRef({ viewport: 0, content: 0 });
  const frame = useRef<number | undefined>(undefined);
  const generation = useRef(0);
  const saved = useRef<ReadingPosition | undefined>(undefined);
  const pendingHeading = useRef<string | undefined>(undefined);
  const lastRestored = useRef<number | undefined>(undefined);
  const interacted = useRef(false);
  const offset = useRef(0);
  const dirty = useRef(false);
  const writeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useCallback(() => {
    if (writeTimer.current !== undefined) clearTimeout(writeTimer.current);
    writeTimer.current = undefined;
    if (!dirty.current) return;
    dirty.current = false;
    const position = positionAt(version, offset.current, offsets.current);
    void AsyncStorage.setItem(storage, JSON.stringify(position)).catch(() => undefined);
  }, [storage, version]);

  useFocusEffect(useCallback(() => flush, [flush]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') flush(); });
    return () => subscription.remove();
  }, [flush]);

  const restore = useCallback(() => {
    const { viewport, content } = size.current;
    if (!scroll.current || !viewport || !content) return;
    const goTo = (y: number, animated: boolean) => {
      const next = Math.max(0, Math.min(y, content - viewport));
      if (!animated && lastRestored.current === next) return;
      lastRestored.current = next;
      scroll.current?.scrollTo({ y: next, animated });
    };
    if (pendingHeading.current) {
      const y = offsets.current.get(pendingHeading.current);
      if (y !== undefined) {
        pendingHeading.current = undefined;
        goTo(y, true);
      }
    } else if (!interacted.current && saved.current) {
      const y = readingDestination(saved.current, version, outline.headings, offsets.current);
      if (y !== undefined) goTo(y, false);
    }
  }, [outline.headings, version]);

  const measure = useCallback(() => {
    if (frame.current !== undefined) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      const page = article.current;
      if (!page) return;
      const current = generation.current;
      restore();
      for (const [index, view] of views.current) {
        const heading = outline.headings[index];
        if (heading) view.measureLayout(page, (_x, y) => {
          if (generation.current !== current || views.current.get(index) !== view) return;
          offsets.current.set(heading.key, y);
          if (saved.current || pendingHeading.current) restore();
        });
      }
    });
  }, [outline.headings, restore]);

  useLayoutEffect(() => {
    offsets.current.clear();
    lastRestored.current = undefined;
    measure();
    return () => {
      generation.current += 1;
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      frame.current = undefined;
    };
  }, [measure]);

  const onHeading = useCallback((index: number, view: ComponentRef<typeof View> | null) => {
    if (view) views.current.set(index, view);
    else views.current.delete(index);
    measure();
  }, [measure]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(storage).then(raw => {
      if (active && !interacted.current) {
        saved.current = parseReadingPosition(raw);
        restore();
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [restore, storage]);

  function jump(heading: Heading) {
    interacted.current = true;
    pendingHeading.current = heading.key;
    setDirectory(false);
    measure();
  }

  function anchor(href: string) {
    try {
      const id = decodeURIComponent(href.slice(1));
      const heading = outline.headings.find(item => item.id === id);
      if (heading) jump(heading);
      return Boolean(heading);
    } catch {
      return false;
    }
  }

  const hasHeadings = outline.headings.length > 0;
  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: hasHeadings
      ? () => <IconButton name="list" label={t('目录', 'Contents')} onPress={() => setDirectory(true)} />
      : undefined });
    return () => navigation.setOptions({ headerRight: undefined });
  }, [hasHeadings, navigation]);

  const pdf = publicationPdfUrl(doc);
  const source = repositorySourceUrl(doc);
  const cover = doc.coverUrl ? fromSite(doc.coverUrl) : undefined;
  const number = (value?: number) => new Intl.NumberFormat().format(value ?? 0);
  const stats = t(
    `${number(doc.readCount)} 次阅读 · ${number(doc.commentCount)} 条评论 · ${number(doc.favoriteCount)} 次收藏 · ${number(doc.shareCount)} 次转发`,
    `${number(doc.readCount)} views · ${number(doc.commentCount)} comments · ${number(doc.favoriteCount)} saves · ${number(doc.shareCount)} shares`,
  );
  const firstLevel = outline.headings.reduce((min, heading) => Math.min(min, heading.level), 6);

  return <>
    <ScrollView ref={scroll} refreshControl={<RefreshControl refreshing={loading} onRefresh={retry} />}
      onLayout={event => { size.current.viewport = event.nativeEvent.layout.height; measure(); }}
      onContentSizeChange={(_width, height) => { size.current.content = height; measure(); }}
      onScrollBeginDrag={() => { interacted.current = true; pendingHeading.current = undefined; }}
      onScroll={event => {
        const y = Math.max(0, event.nativeEvent.contentOffset.y);
        if (interacted.current && y !== offset.current) {
          dirty.current = true;
          if (writeTimer.current === undefined) writeTimer.current = setTimeout(flush, 800);
        }
        offset.current = y;
      }}
      onScrollEndDrag={flush} onMomentumScrollEnd={flush} scrollEventThrottle={48}
      style={{ backgroundColor: palette.background }} contentContainerStyle={styles.container}>
      <View ref={article} collapsable={false} style={[styles.page, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <Taxonomy doc={doc} openTag={openTag}>
          {accountId && accountId === doc.authorUid && doc.editor === 'markdown' &&
            <IconButton name="edit-2" label={t('编辑文章', 'Edit article')} onPress={() => edit(doc.id)} />}
          <IconButton name="share" label={t('分享', 'Share')} onPress={() => {
            void Share.share({ message: `${doc.title}\n${contentUrl(doc)}` }).catch(() => undefined);
          }} />
        </Taxonomy>
        {cover && failedCover !== cover && <Image source={{ uri: cover }} onError={() => setFailedCover(cover)}
          resizeMode="cover" style={[styles.cover, { backgroundColor: palette.background }]} />}
        <Text testID="rinspace-native-article-body" accessibilityRole="header" style={[styles.title, { color: palette.accent }]}>{doc.title}</Text>
        <View style={[styles.byline, { borderColor: palette.line }]}>
          <Byline doc={doc} onLink={onLink} showDate />
          {doc.type !== 'announcement' && <Pressable accessibilityRole="link" onPress={() => openOriginal(`${contentUrl(doc)}#comments`)}>
            <Text style={[styles.stats, { color: palette.secondary }]}>{stats}</Text>
          </Pressable>}
        </View>
        {outline.hasTextFormulas && <View style={[styles.formulaNotice, { backgroundColor: palette.background, borderColor: palette.line }]}>
          <Text style={{ color: palette.secondary, flex: 1 }}>{t('公式显示为 LaTeX', 'Formulas shown as LaTeX')}</Text>
          <Pressable accessibilityRole="button" onPress={() => openOriginal(pdf ?? contentUrl(doc))} style={styles.webLink}>
            <Text style={{ color: palette.accent, fontWeight: '600' }}>{t('查看排版原文', 'View formatted article')}</Text>
          </Pressable>
        </View>}
        {savedCopy && <Feedback message={t('暂时无法更新，正在看本机副本', 'Couldn’t update. Showing the saved copy.')} retry={retry} />}
        {html ? <ArticleBody html={outline.html} onLink={onLink} onHeading={onHeading} onAnchor={anchor} /> :
          <Feedback message={doc.excerpt || t('这篇内容暂无可显示的正文', 'The article text is unavailable')} />}
        {(source || pdf || doc.type !== 'announcement') && <View style={styles.information}>
          <Text accessibilityRole="header" style={[styles.informationTitle, { color: palette.text }]}>{t('文章信息', 'Article information')}</Text>
          {source && <PublicationLink title={t('Gitea 源码', 'Gitea source')} icon="code" onPress={() => onLink(source)} />}
          {pdf && <PublicationLink title={t('查看 PDF', 'View PDF')} icon="file-text" onPress={() => openOriginal(pdf)} />}
          {doc.type !== 'announcement' && <PublicationLink title={t('查看评论', 'View comments')} icon="message-square"
            onPress={() => openOriginal(`${contentUrl(doc)}#comments`)} />}
        </View>}
      </View>
    </ScrollView>
    <Modal visible={directory} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setDirectory(false)}>
      <SafeAreaView style={[styles.directory, { backgroundColor: palette.background }]} accessibilityViewIsModal>
        <View style={[styles.directoryHeader, { borderBottomColor: palette.line }]}>
          <Text accessibilityRole="header" style={[styles.directoryTitle, { color: palette.text }]}>{t('目录', 'Contents')}</Text>
          <IconButton name="x" label={t('关闭目录', 'Close contents')} onPress={() => setDirectory(false)} />
        </View>
        <ScrollView contentContainerStyle={styles.directoryList}>
          {outline.headings.map(heading => <Pressable key={heading.key} accessibilityRole="button" onPress={() => jump(heading)}
            style={({ pressed }) => [styles.directoryRow, { paddingStart: 14 + (heading.level - firstLevel) * 14,
              borderBottomColor: palette.line, backgroundColor: pressed ? palette.background : palette.surface }]}>
            <Text style={{ color: palette.text, fontSize: 16 }}>{heading.title}</Text>
          </Pressable>)}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', paddingHorizontal: 10, paddingTop: 12, paddingBottom: 26 },
  page: { width: '100%', maxWidth: 742, gap: 12, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 15 },
  title: { fontSize: 27, lineHeight: 35, fontWeight: '700' },
  cover: { width: '100%', aspectRatio: 1.9, borderRadius: 8 },
  byline: { paddingBottom: 13, borderBottomWidth: StyleSheet.hairlineWidth, gap: 4 },
  stats: { fontSize: 13, lineHeight: 19 },
  information: { gap: 4, marginTop: 10 },
  informationTitle: { fontSize: 17, fontWeight: '700', marginBottom: 4 },
  formulaNotice: { gap: 8, paddingHorizontal: 10, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 8 },
  webLink: { minHeight: 44, justifyContent: 'center' },
  directory: { flex: 1 },
  directoryHeader: { justifyContent: 'space-between', paddingVertical: 9, paddingHorizontal: 16, flexDirection: 'row',
    alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  directoryTitle: { fontSize: 20, fontWeight: '700' },
  directoryList: { paddingBottom: 22 },
  directoryRow: { minHeight: 48, justifyContent: 'center', paddingVertical: 10, paddingEnd: 14, borderBottomWidth: StyleSheet.hairlineWidth },
});
