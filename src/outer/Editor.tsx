import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { usePreventRemove } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { request } from '../inner/api';
import { markedSection, outerDocument } from './api';
import type { PublicDocument } from './api';
import { Action, Feedback, IconButton, t, usePalette } from '../inner/ui';
import { ArticleBody, markdownPreview } from './ArticleBody';
import type { useOuterSession } from './auth';
import { publishArticle } from './publish';
import type { ArticleDraft, PreparedArticle } from './publish';

const draftDirectory = new Directory(Paths.document, 'rinspace-article-drafts');
const draftKey = (author: string, id = 'new') => `@rinspace/native-article:${author}:${id}`;

export async function hasLegacyArticleDraft(owner: string) {
  try {
    const raw = await AsyncStorage.getItem(draftKey(owner));
    if (!raw) return false;
    const draft = JSON.parse(raw) as ArticleDraft;
    return !draft.publishedId && Boolean(draft.title || draft.markdown || draft.tags || draft.photos?.length);
  } catch {
    return false;
  }
}

function blankDraft(): ArticleDraft {
  return { title: '', markdown: '', tags: '', operationId: Crypto.randomUUID(), photos: [], savedAt: Date.now() };
}

export function ArticleEditor({ auth, open, onLink, id, legacyOwner }: {
  auth: ReturnType<typeof useOuterSession>;
  id?: string;
  legacyOwner?: string;
  open: (id: string) => void;
  onLink: (url: string) => void;
}) {
  const palette = usePalette();
  const [draft, setDraft] = useState<ArticleDraft>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState<'photo' | 'publish'>();
  const [message, setMessage] = useState<string>();
  const [project, setProject] = useState<PublicDocument>();
  const [destination, setDestination] = useState<string>();
  const select = useRef({ start: 0, end: 0 });
  const writing = useRef<Promise<unknown>>(Promise.resolve());
  const authorKey = useRef(legacyOwner ?? auth.user?.id ?? 'local');
  const storageKey = draftKey(authorKey.current, id);

  usePreventRemove(Boolean(busy), () => undefined);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setMessage(undefined);
    void (async () => {
      try {
        const existing = await AsyncStorage.getItem(storageKey);
        let initial = existing ? JSON.parse(existing) as ArticleDraft : blankDraft();
        if (id) {
          const token = await auth.getToken();
          if (!token) throw new Error('Sign in to edit an existing article');
          const document = await outerDocument(id, undefined, token);
          if (document.authorUid !== auth.user?.id || document.editor !== 'markdown') throw new Error('Cannot edit this article');
          if (active) setProject(document);
          if (!existing) {
            const markdown = markedSection(document.body, 'RIN_MARKDOWN_SOURCE');
            if (!markdown) throw new Error('Source not available');
            initial = { ...initial, title: document.title, markdown, tags: (document.tags ?? []).join(', ') };
          }
        }
        if (active) setDraft(initial);
      } catch {
        if (active) setMessage(t('暂时无法读取草稿', 'Couldn’t read the saved draft'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [attempt]);

  function store(next: ArticleDraft) {
    setDraft(next);
    const storage = storageKey;
    const write = writing.current.catch(() => undefined).then(() => AsyncStorage.setItem(storage, JSON.stringify(next)));
    writing.current = write;
    void write.catch(() => setMessage(t('本机草稿保存失败', 'Couldn’t save the draft on this device')));
    return write;
  }

  function edit(fields: Partial<ArticleDraft>) {
    if (!draft) return;
    void store({ ...draft, ...fields, prepared: undefined, publishedId: undefined, operationId: Crypto.randomUUID(), savedAt: Date.now() });
  }

  function insert(prefix: string, suffix = '') {
    if (!draft || busy) return;
    const { start, end } = select.current;
    const current = draft.markdown;
    edit({ markdown: current.slice(0, start) + prefix + current.slice(start, end) + suffix + current.slice(end) });
  }

  async function pickPhoto() {
    if (!draft || busy || draft.photos.length >= 8) return;
    setBusy('photo');
    try {
      const image = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (image.canceled) return;
      const asset = image.assets[0];
      const source = new File(asset.uri);
      if ((asset.fileSize ?? source.size) > 10 * 1024 * 1024) {
        setMessage(t('请选择小于 10 MB 的图片', 'Choose an image under 10 MB'));
        return;
      }
      const id = Crypto.randomUUID();
      const name = id + (asset.fileName?.match(/\.[a-z0-9]{1,7}$/i)?.[0] ?? '.jpg');
      const file = new File(draftDirectory, name);
      draftDirectory.create({ intermediates: true, idempotent: true });
      source.copy(file);
      const position = select.current.start;
      const markdown = draft.markdown.slice(0, position) + `\n![${t('图片', 'Image')}](${file.uri})\n` + draft.markdown.slice(position);
      edit({ markdown, photos: [...draft.photos, { id, path: file.uri, name, type: asset.mimeType || source.type || 'image/jpeg' }] });
      setMessage(undefined);
    } catch {
      setMessage(t('暂时无法添加图片', 'Couldn’t add this image'));
    } finally {
      setBusy(undefined);
    }
  }

  async function submit() {
    if (!draft?.title.trim() || !draft.markdown.trim() || busy || (id && !project)) return;
    if (!auth.user) {
      await auth.signIn();
      return;
    }
    setBusy('publish');
    setMessage(undefined);
    const controller = new AbortController();
    try {
      await writing.current;
      const token = await auth.getToken();
      if (!token) throw new Error('Session unavailable');
      const persist = async (prepared: PreparedArticle) => { await store({ ...draft, prepared }); };
      let result;
      if (draft.publishedId) result = await outerDocument(draft.publishedId, controller.signal, token);
      else result = await publishArticle(draft, token, stage => {
        if (stage.startsWith('upload:')) setMessage(t('上传图片', 'Uploading image') + ' ' + stage.slice(7));
        else if (stage === 'queued') setMessage(t('正在排队渲染…', 'Waiting to render…'));
        else if (stage === 'running') setMessage(t('正在渲染文章…', 'Rendering article…'));
        else setMessage(t('正在提交发布…', 'Submitting article…'));
      }, controller.signal, persist, project);
      if ('submissionId' in result) {
        setMessage(result.state === 'rejected'
          ? t('这次发布未通过审核，草稿已保留', 'Review declined. Your draft is saved.')
          : t('已提交审核，草稿已保留', 'Submitted for review. Your draft is saved.'));
        return;
      }
      if (result.publicationPending) {
        await store({ ...draft, publishedId: result.id });
        setMessage(t('稿件已提交，等待发布完成', 'Submitted. Publication is still processing.'));
        return;
      }
      await AsyncStorage.removeItem(storageKey);
      for (const photo of draft.photos) {
        try {
          const file = new File(draftDirectory, photo.name);
          if (file.exists) file.delete();
        } catch {
          // Published draft no longer needs this local image.
        }
      }
      setMessage(t('发布成功', 'Published'));
      setDestination(result.id);
    } catch {
      setMessage(t('发布暂未完成，可以重试。草稿已保留。', 'Couldn’t finish publishing. Try again. Your draft is saved.'));
    } finally {
      controller.abort();
      setBusy(undefined);
    }
  }

  async function loadCloudDraft() {
    if (!draft || !auth.user || busy) return;
    try {
      const token = await auth.getToken();
      if (!token) return;
      const remoteKey = `${auth.user.id}:milkdown:blog-markdown:${project?.slug ?? 'new'}`;
      const response = await request<{ draft: { version: number; title: string; markdown: string; tags?: string } } | undefined>(
        `/api/rin-writer/draft?key=${encodeURIComponent(remoteKey)}`, {}, token);
      const saved = response?.draft;
      if (!saved || saved.version !== 1 || typeof saved.title !== 'string' || typeof saved.markdown !== 'string') {
        setMessage(t('没有可恢复的云端草稿', 'There is no saved cloud draft'));
        return;
      }
      edit({ title: saved.title, markdown: saved.markdown, tags: typeof saved.tags === 'string' ? saved.tags : '' });
      setMessage(t('已恢复云端草稿', 'Cloud draft restored'));
    } catch {
      setMessage(t('暂时无法读取云端草稿', 'Couldn’t load your cloud draft'));
    }
  }

  if (!draft) return <Feedback loading={loading} message={message} retry={!loading ? () => setAttempt(previous => previous + 1) : undefined} />;
  const field = { color: palette.text, borderColor: palette.line, backgroundColor: palette.surface };

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        <TextInput style={[styles.title, styles.field, field]} value={draft.title} onChangeText={title => edit({ title })}
          editable={!busy && !destination && !draft.publishedId} placeholderTextColor={palette.secondary} placeholder={t('文章标题', 'Article title')} accessibilityLabel={t('文章标题', 'Article title')} />
        <TextInput style={[styles.field, field]} value={draft.tags} onChangeText={tags => edit({ tags })}
          editable={!busy && !destination && !draft.publishedId} placeholderTextColor={palette.secondary} placeholder={t('标签，以逗号分隔', 'Tags separated by commas')} accessibilityLabel={t('标签', 'Tags')} />
        {auth.user && !draft.markdown.trim() && !draft.title.trim() &&
          <Action label={t('恢复云端草稿', 'Restore cloud draft')} onPress={() => void loadCloudDraft()} />}
        <View style={styles.controls}>
          <IconButton name="bold" label={t('粗体', 'Bold')} disabled={Boolean(preview || busy || destination || draft.publishedId)} onPress={() => insert('**', '**')} />
          <IconButton name="hash" label={t('小标题', 'Heading')} disabled={Boolean(preview || busy || destination || draft.publishedId)} onPress={() => insert('\n## ')} />
          <IconButton name="image" label={t('选图', 'Add image')} disabled={Boolean(preview || busy || destination || draft.publishedId) || draft.photos.length >= 8} onPress={() => void pickPhoto()} />
          <Action label={preview ? t('继续编辑', 'Edit') : t('预览', 'Preview')} onPress={() => setPreview(!preview)} />
        </View>
        {preview ? <ArticleBody html={markdownPreview(draft.markdown)} onLink={onLink} /> : (
          <TextInput accessibilityLabel={t('Markdown 正文', 'Markdown body')} placeholder={t('开始写作', 'Start writing')}
            placeholderTextColor={palette.secondary} value={draft.markdown} onChangeText={markdown => edit({ markdown })}
            onSelectionChange={({ nativeEvent }) => { select.current = nativeEvent.selection; }} multiline textAlignVertical="top"
            editable={!busy && !destination && !draft.publishedId} style={[styles.field, styles.source, field]} />
        )}
        {(message || auth.error) && <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>
          {message ?? (auth.error === 'unavailable' ? t('表世界手机授权暂未开放，草稿可继续在本机编辑', 'Mobile sign-in is unavailable. You can keep editing locally.')
            : t('登录暂时未能完成', 'Couldn’t finish signing in.'))}
        </Text>}
        <Action disabled={Boolean(busy || auth.busy) || !draft.title.trim() || !draft.markdown.trim()}
          label={destination ? t('打开文章', 'Open article') : busy === 'publish' ? t('发布中…', 'Publishing…') : draft.publishedId ? t('查看发布进度', 'Check publication') : auth.user ? t('发布文章', 'Publish') : t('登录后发布', 'Sign in to publish')}
          onPress={destination ? () => open(destination) : () => void submit()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  body: { gap: 12, padding: 16, paddingBottom: 28 },
  field: { minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 12, fontSize: 16 },
  title: { fontSize: 21, fontWeight: '600' },
  controls: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  source: { minHeight: 240, fontSize: 17, lineHeight: 25 },
});
