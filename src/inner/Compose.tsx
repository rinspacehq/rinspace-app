import Feather from '@expo/vector-icons/Feather';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { HeaderHeightContext } from '@react-navigation/elements';
import { usePreventRemove } from '@react-navigation/native';
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BackHandler, Image, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { siteOrigin } from '../navigation';
import { ApiError, postJson, request } from './api';
import type { Account, Attachment, InstanceLimits, Status } from './api';
import { PollEditor } from './PollEditor';
import { defaultPollLimits, preparePoll } from './polls';
import type { PollDraft } from './polls';
import { replyPostText, restoreReplyBody } from './reply';
import type { ReplyTarget } from './reply';
import type { StackNav } from './Screen';
import { Feedback, IconButton, t, usePalette } from './ui';

interface Photo {
  key: string;
  uri: string;
  type: string;
  name: string;
  description: string;
  mediaId?: string;
  ready?: boolean;
}

interface Draft {
  text: string;
  replyBody?: true;
  photos: Photo[];
  poll?: PollDraft;
  visibility: Status['visibility'];
  key: string;
}

const photoDirectory = new Directory(Paths.document, 'rinspace-post-drafts');
const visibilityOptions: { value: Status['visibility']; label: string }[] = [
  { value: 'public', label: t('公开', 'Public') },
  { value: 'unlisted', label: t('低调公开', 'Quiet public') },
  { value: 'private', label: t('仅关注者', 'Followers') },
  { value: 'direct', label: t('仅提及的人', 'Mentioned people') },
];

function deletePhoto(photo: Photo) {
  try {
    const file = new File(photoDirectory, photo.name);
    if (file.exists) file.delete();
  } catch {
    // The draft no longer references this file.
  }
}

function uploadPhoto(photo: Photo, token: string, progress: (value: number) => void) {
  return new Promise<Attachment>((resolve, reject) => {
    const upload = new XMLHttpRequest();
    const body = new FormData();
    body.append('file', { uri: photo.uri, type: photo.type, name: photo.name } as unknown as Blob);
    if (photo.description) body.append('description', photo.description);
    upload.open('POST', `${siteOrigin}/api/v2/media`);
    upload.timeout = 60_000;
    upload.setRequestHeader('Accept', 'application/json');
    upload.setRequestHeader('Authorization', `Bearer ${token}`);
    upload.upload.onprogress = event => {
      if (event.lengthComputable) progress(event.loaded / event.total);
    };
    upload.onload = () => {
      if (upload.status < 200 || upload.status >= 300) {
        reject(new ApiError(upload.status));
        return;
      }
      try { resolve(JSON.parse(upload.responseText) as Attachment); } catch (error) { reject(error); }
    };
    upload.onerror = upload.ontimeout = upload.onabort = () => reject(new Error('Upload interrupted'));
    upload.send(body);
  });
}

async function waitForImage(id: string, token: string) {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const media = await request<Attachment>(`/api/v1/media/${encodeURIComponent(id)}`, {}, token);
    if (media.url) return;
    await new Promise<void>(resolve => setTimeout(resolve, 1000));
  }
  throw new Error('Media processing has not finished');
}

function ComposerSend({ disabled, label, send, sheet }: {
  disabled: boolean; label: string; send: () => void; sheet?: boolean;
}) {
  const palette = usePalette();
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }}
    testID="rinspace-send-post" disabled={disabled} onPress={send}
    style={[styles.send, sheet && [styles.replySend, { backgroundColor: disabled ? palette.line : palette.accent }]]}>
    <Text style={{ color: disabled ? palette.secondary : sheet ? palette.onAccent : palette.accent, fontWeight: '700', fontSize: 16 }}>{label}</Text>
  </Pressable>;
}

function ComposerHeader({ navigation, busy, disabled, label, send }: {
  navigation: StackNav; busy: boolean; disabled: boolean; label: string; send: () => void;
}) {
  const sendCurrent = useRef(send);
  usePreventRemove(busy, () => undefined);
  useLayoutEffect(() => { sendCurrent.current = send; });
  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: () => <ComposerSend disabled={disabled} label={label} send={() => sendCurrent.current()} /> });
  }, [disabled, label, navigation]);
  return null;
}

type ComposePresentation =
  | { navigation: StackNav; reply?: undefined; close?: undefined }
  | { navigation?: undefined; reply: ReplyTarget; close: () => void };

export function Compose({ account, token, reply, navigation, close, onPosted }: {
  account: Account;
  token: string;
  onPosted: (status: Status) => void;
} & ComposePresentation) {
  const palette = usePalette();
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  const { bottom } = useSafeAreaInsets();
  const storageKey = `@rinspace/drafts/${account.id}/${reply?.id ?? 'post'}`;
  const recipient = reply && reply.account.id !== account.id ? `@${reply.account.acct}` : undefined;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [limits, setLimits] = useState<InstanceLimits['configuration']>();
  const [loadingDraft, setLoadingDraft] = useState(true);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState<'pick' | 'send' | null>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [sent, setSent] = useState<Status>();
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const working = useRef(false);
  const notified = useRef(false);
  useEffect(() => {
    if (sent && !busy && !notified.current) {
      notified.current = true;
      onPosted(sent);
    }
  }, [busy, onPosted, sent]);

  const closeDraft = useCallback(() => {
    if (close && !working.current && !sent) void pending.current.catch(() => undefined).then(close);
  }, [close, sent]);

  useEffect(() => {
    if (!close) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (visibilityOpen) setVisibilityOpen(false);
      else closeDraft();
      return true;
    });
    return () => subscription.remove();
  }, [close, closeDraft, visibilityOpen]);

  useEffect(() => {
    let ignore = false;
    AsyncStorage.getItem(storageKey).then(value => {
      if (ignore) return;
      const initial: Draft = {
        visibility: reply?.visibility ?? account.source?.privacy ?? 'public',
        text: '',
        replyBody: reply ? true : undefined,
        photos: [],
        key: Crypto.randomUUID(),
      };
      const saved = value ? JSON.parse(value) as Draft : initial;
      setDraft(reply && !saved.replyBody ? { ...saved, text: restoreReplyBody(saved.text, recipient), replyBody: true } : saved);
    }).catch(() => {
      if (!ignore) setError(t('暂时无法读取草稿', 'Couldn’t load the draft'));
    }).finally(() => {
      if (!ignore) setLoadingDraft(false);
    });
    return () => { ignore = true; };
  }, [account.source?.privacy, recipient, reload, reply, storageKey]);

  useEffect(() => {
    const abort = new AbortController();
    void request<InstanceLimits>('/api/v2/instance', { signal: abort.signal }).then(value => {
      setLimits(value.configuration);
    }).catch(() => undefined);
    return () => abort.abort();
  }, []);

  function save(next: Draft, rotateKey = false) {
    const value = rotateKey ? { ...next, key: Crypto.randomUUID() } : next;
    setDraft(value);
    const write = pending.current.catch(() => undefined).then(() => AsyncStorage.setItem(storageKey, JSON.stringify(value)));
    pending.current = write;
    void write.catch(() => setError(t('草稿暂时无法保存到本机', 'Couldn’t save the draft on this device')));
    return write;
  }

  const photoLimit = limits?.statuses.max_media_attachments ?? 4;
  const pollLimits = limits?.polls ?? defaultPollLimits;
  const poll = draft?.poll ? preparePoll(draft.poll, pollLimits) : undefined;
  const body = draft?.text.trim() ?? '';
  const hasBody = body !== '' && body.toLowerCase() !== recipient?.toLowerCase();
  const canSend = Boolean(draft && (draft.poll ? poll && hasBody && !draft.photos.length : hasBody || draft.photos.length));
  const textLimit = limits?.statuses.max_characters ?? 500;
  const reserved = limits?.statuses.characters_reserved_per_url ?? 23;
  const counted = (body || draft?.photos.length ? replyPostText(body, recipient) : '').replace(/https?:\/\/[^\s]+/gi, 'x'.repeat(reserved));
  const length = Array.from(counted).length;

  async function pick() {
    if (!draft || working.current || draft.poll || draft.photos.length >= photoLimit) return;
    working.current = true;
    setBusy('pick');
    setError('');
    const added: Photo[] = [];
    try {
      const selection = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: photoLimit - draft.photos.length,
        quality: 1,
      });
      if (selection.canceled) return;
      photoDirectory.create({ intermediates: true, idempotent: true });
      const imageLimit = limits?.media_attachments.image_size_limit ?? 10 * 1024 * 1024;
      for (const asset of selection.assets.slice(0, photoLimit - draft.photos.length)) {
        const source = new File(asset.uri);
        const type = asset.mimeType || source.type || 'image/jpeg';
        if (!type.startsWith('image/') || (limits?.media_attachments.supported_mime_types &&
          !limits.media_attachments.supported_mime_types.includes(type))) {
          throw new Error(t('图片格式暂不支持', 'Unsupported image type'));
        }
        if ((asset.fileSize ?? source.size) > imageLimit) throw new Error(t('图片超过上传大小限制', 'An image exceeds the upload limit'));
        const key = Crypto.randomUUID();
        const suffix = (asset.fileName ?? '').match(/\.[a-z0-9]{1,7}$/i)?.[0] ?? '.' + type.split('/')[1].replace(/[^a-z0-9]/gi, '');
        const file = new File(photoDirectory, key + suffix);
        source.copy(file);
        added.push({ key, uri: file.uri, type, name: file.name, description: '' });
      }
    } catch (reason) {
      setError(reason instanceof Error && [t('图片格式暂不支持', 'Unsupported image type'), t('图片超过上传大小限制', 'An image exceeds the upload limit')].includes(reason.message)
        ? reason.message : t('暂时无法选择图片', 'Couldn’t select images'));
    } finally {
      if (added.length) void save({ ...draft, photos: [...draft.photos, ...added] }, true);
      working.current = false;
      setBusy(null);
    }
  }

  async function send() {
    if (!draft || working.current || length > textLimit || !canSend) return;
    working.current = true;
    setBusy('send');
    setError('');
    const requestDraft = { ...draft, photos: [...draft.photos] };
    try {
      await save(requestDraft);
      for (const [index, photo] of requestDraft.photos.entries()) {
        if (photo.ready) continue;
        let mediaId = photo.mediaId;
        if (mediaId) {
          try {
            await waitForImage(mediaId, token);
          } catch (reason) {
            if (!(reason instanceof ApiError && reason.status === 404)) throw reason;
            mediaId = undefined;
          }
        }
        if (!mediaId) {
          setProgress(previous => ({ ...previous, [photo.key]: 0 }));
          const media = await uploadPhoto(photo, token, value => setProgress(previous => ({ ...previous, [photo.key]: value })));
          if (!media.id) throw new Error('Missing media ID');
          mediaId = media.id;
          requestDraft.photos[index] = { ...photo, mediaId };
          await save({ ...requestDraft, photos: [...requestDraft.photos] });
          if (!media.url) await waitForImage(mediaId, token);
        }
        requestDraft.photos[index] = { ...photo, mediaId, ready: true };
        await save({ ...requestDraft, photos: [...requestDraft.photos] });
      }
      const status = await postJson<Status>('/api/v1/statuses', {
        status: replyPostText(requestDraft.text, recipient),
        visibility: requestDraft.visibility,
        in_reply_to_id: reply?.id,
        media_ids: requestDraft.photos.map(photo => photo.mediaId),
        ...(poll && { poll }),
      }, token, { 'Idempotency-Key': requestDraft.key });
      await AsyncStorage.removeItem(storageKey).catch(() => undefined);
      requestDraft.photos.forEach(deletePhoto);
      setSent(status);
    } catch (reason) {
      setProgress({});
      setError(reason instanceof ApiError && reason.status === 401
        ? t('登录已失效，草稿已保留。请重新登录后发送。', 'Sign in again to send. Your draft is saved.')
        : t('发送失败，可以重试。草稿会保留在这里。', 'Couldn’t send. Try again. Your draft stays here.'));
    } finally {
      setBusy(null);
      working.current = false;
    }
  }

  const sendDisabled = Boolean(busy || sent) || length > textLimit || !canSend;
  const sendLabel = busy === 'send' ? t('发送中…', 'Sending…') : reply ? t('回复', 'Reply') : t('发布', 'Post');
  const currentVisibility = visibilityOptions.findIndex(option => option.value === draft?.visibility);
  const allowed = reply ? visibilityOptions.slice(Math.max(0, visibilityOptions.findIndex(option => option.value === reply.visibility))) : visibilityOptions;

  const visibilityMenu = draft && <View accessibilityViewIsModal={!reply} style={[styles.visibilityMenu, { backgroundColor: palette.surface }]}>
    <Text accessibilityRole="header" style={{ color: palette.text, fontSize: 17, fontWeight: '600' }}>{t('谁可以看到这条推文？', 'Who can see this post?')}</Text>
    {allowed.map(option => (
      <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked: option.value === draft.visibility }}
        style={styles.visibilityOption} onPress={() => {
          setVisibilityOpen(false);
          if (option.value !== draft.visibility) void save({ ...draft, visibility: option.value }, true);
        }}>
        <Text style={{ color: palette.accent, fontSize: 16 }}>{option.label}</Text>
      </Pressable>
    ))}
  </View>;

  const editor = draft ?
      <ScrollView keyboardShouldPersistTaps="handled" style={reply && styles.replyScroll}
        contentContainerStyle={[styles.page, reply && styles.replyPage]}>
        <TextInput
          accessibilityLabel={reply ? t('回复内容', 'Reply text') : t('推文内容', 'Post text')}
          testID={reply ? 'rinspace-reply-input' : undefined}
          placeholder={reply ? t('写下你的回复…', 'Write your reply…') : t('想说点什么？', 'What’s on your mind?')}
          placeholderTextColor={palette.secondary}
          value={draft.text}
          onChangeText={text => { void save({ ...draft, text }, true); }}
          style={[styles.input, { color: palette.text, borderColor: palette.line, backgroundColor: palette.surface }, reply && styles.replyInput]}
          editable={!busy}
          multiline
          autoFocus
          textAlignVertical="top"
        />
        {draft.photos.map(photo => (
          <View key={photo.key} style={[styles.photoRow, { borderColor: palette.line }]}>
            <Image source={{ uri: photo.uri }} style={styles.thumbnail} />
            <View style={{ flex: 1, gap: 5 }}>
              <TextInput value={photo.description} editable={!busy} placeholder={t('添加图片描述', 'Add image description')}
                accessibilityLabel={t('图片描述', 'Image description')} placeholderTextColor={palette.secondary} style={{ color: palette.text }}
                maxLength={1500}
                onChangeText={description => { void save({ ...draft, photos: draft.photos.map(item => item.key === photo.key
                  ? { ...item, description, mediaId: undefined, ready: false } : item) }, true); }} />
              {(photo.mediaId || progress[photo.key] !== undefined) && <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>
                {photo.ready ? t('已上传', 'Uploaded') : photo.mediaId ? t('正在处理', 'Processing') : `${t('上传中', 'Uploading')} ${Math.round(progress[photo.key] * 100)}%`}
              </Text>}
            </View>
            <IconButton name="x" label={t('移除图片', 'Remove image')} disabled={Boolean(busy)} onPress={() => {
              void save({ ...draft, photos: draft.photos.filter(item => item.key !== photo.key) }, true)
                .then(() => deletePhoto(photo)).catch(() => undefined);
            }} />
          </View>
        ))}
        {draft.poll && <PollEditor draft={draft.poll} limits={pollLimits} disabled={Boolean(busy)}
          update={next => { void save({ ...draft, poll: next }, true); }}
          remove={() => { void save({ ...draft, poll: undefined }, true); }} />}
        <View style={styles.controls}>
          <IconButton name="image" label={t('选择图片', 'Choose photos')} onPress={() => void pick()} disabled={Boolean(busy || draft.poll) || draft.photos.length >= photoLimit} />
          {!draft.poll && <IconButton name="bar-chart-2" label={t('添加投票', 'Add poll')}
            disabled={Boolean(busy || draft.photos.length) || pollLimits.max_options < 2}
            onPress={() => { void save({ ...draft, poll: {
              options: ['', ''], multiple: false, expires_in: Math.min(pollLimits.max_expiration, Math.max(86400, pollLimits.min_expiration)),
            } }, true); }} />}
          <Pressable accessibilityRole="button" accessibilityLabel={t('切换可见范围', 'Change visibility')}
            disabled={Boolean(busy) || allowed.length === 1}
            onPress={() => setVisibilityOpen(value => !value)}>
            <Text style={{ color: palette.accent, paddingVertical: 10 }}>{visibilityOptions[currentVisibility]?.label}</Text>
          </Pressable>
          <Text style={{ color: length > textLimit ? '#b94141' : palette.secondary, marginLeft: 'auto' }}>{length}/{textLimit}</Text>
          {reply && <ComposerSend disabled={sendDisabled} label={sendLabel} send={() => void send()} sheet />}
        </View>
        {reply && visibilityOpen && visibilityMenu}
        {poll && !hasBody && <Text style={{ color: palette.secondary }}>
          {t('在正文里写下要投票的问题', 'Write the poll question in your post')}
        </Text>}
        {error ? <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>{error}</Text> : null}
      </ScrollView> : <Feedback loading={loadingDraft} message={error || undefined} retry={error ? () => {
      setError('');
      setLoadingDraft(true);
      setReload(value => value + 1);
    } : undefined} />;

  if (reply) {
    return <KeyboardAvoidingView style={styles.sheetBackdrop} behavior="padding">
      <Pressable accessible={false} onPress={closeDraft} style={StyleSheet.absoluteFill} />
      <View testID="rinspace-reply-sheet" accessibilityViewIsModal style={[styles.sheet, { backgroundColor: palette.surface, paddingBottom: bottom }]}>
        <View testID="rinspace-reply-context" style={[styles.sheetHeader, { borderBottomColor: palette.line }]}>
          <View style={styles.replyPreview}>
            <Text style={{ color: palette.text, fontWeight: '600' }} numberOfLines={1}>{t('回复给', 'Replying to')} @{reply.account.acct}</Text>
            {!!reply.preview && <Text numberOfLines={1} style={{ color: palette.secondary }}>{reply.preview}</Text>}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('关闭回复', 'Close reply')} testID="rinspace-close-reply"
            onPress={closeDraft} disabled={Boolean(busy || sent)} style={styles.close}>
            <Feather name="x" size={20} color={palette.secondary} />
          </Pressable>
        </View>
        {editor}
      </View>
    </KeyboardAvoidingView>;
  }

  return <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={headerHeight}>
    {navigation && <ComposerHeader navigation={navigation} busy={Boolean(busy)} disabled={sendDisabled} label={sendLabel} send={() => void send()} />}
    {editor}
    <Modal visible={visibilityOpen} transparent animationType="fade" onRequestClose={() => setVisibilityOpen(false)}>
      <View style={styles.modal}>
        <Pressable accessibilityLabel={t('关闭', 'Close')} onPress={() => setVisibilityOpen(false)} style={StyleSheet.absoluteFill} />
        {visibilityMenu}
      </View>
    </Modal>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  send: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  page: { padding: 16, gap: 14 },
  input: { minHeight: 144, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 12, fontSize: 17, lineHeight: 24 },
  replySend: { paddingHorizontal: 15, alignItems: 'center', borderRadius: 22 },
  sheetBackdrop: { ...StyleSheet.absoluteFill, zIndex: 1, elevation: 9, justifyContent: 'flex-end', backgroundColor: '#0003' },
  sheet: { alignSelf: 'center', width: '100%', maxWidth: 680, borderTopStartRadius: 18, borderTopEndRadius: 18, flexShrink: 1, overflow: 'hidden' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', paddingStart: 16, paddingEnd: 6, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  replyScroll: { flexGrow: 0, flexShrink: 1 },
  replyPage: { padding: 12, gap: 8 },
  replyPreview: { flex: 1, gap: 3 },
  replyInput: { minHeight: 72, maxHeight: 124, borderWidth: 0, backgroundColor: 'transparent', padding: 4 },
  controls: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10 },
  modal: { flex: 1, justifyContent: 'center', padding: 28, backgroundColor: '#0007' },
  visibilityMenu: { alignSelf: 'center', width: '100%', maxWidth: 360, borderRadius: 16, padding: 18, gap: 4 },
  visibilityOption: { minHeight: 46, justifyContent: 'center' },
  thumbnail: { width: 57, height: 57, borderRadius: 7 },
});
