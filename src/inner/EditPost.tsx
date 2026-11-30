import { useHeaderHeight } from '@react-navigation/elements';
import { useNavigation, usePreventRemove } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput } from 'react-native';

import { ApiError, request, statusPath } from './api';
import type { Status } from './api';
import { Action, Feedback, t, usePalette } from './ui';

export function EditPost({ id, accountId, token, onSaved }: {
  id: string;
  accountId: string;
  token: string;
  onSaved: (status: Status) => void;
}) {
  const palette = usePalette();
  const navigation = useNavigation();
  const header = useHeaderHeight();
  const [post, setPost] = useState<Status>();
  const [original, setOriginal] = useState('');
  const [text, setText] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState<number>();
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Status>();
  const savingNow = useRef(false);
  const notified = useRef(false);
  usePreventRemove(saving || Boolean(post && !saved && text !== original), ({ data }) => {
    if (saving) return;
    Alert.alert(t('放弃这次修改？', 'Discard your changes?'), undefined, [
      { text: t('继续编辑', 'Keep editing'), style: 'cancel' },
      { text: t('放弃修改', 'Discard'), style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });
  useEffect(() => {
    if (saved && !saving && !notified.current) {
      notified.current = true;
      onSaved(saved);
    }
  }, [onSaved, saved, saving]);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setLoadError(undefined);
    void Promise.all([request<Status>(statusPath(id), options, token),
      request<{ text: string }>(`${statusPath(id)}/source`, options, token)]).then(([status, source]) => {
      if (controller.signal.aborted) return;
      if (status.account.id !== accountId || typeof source.text !== 'string') throw new ApiError(403);
      setPost(status);
      setOriginal(source.text);
      setText(source.text);
    }).catch(error => {
      if (!controller.signal.aborted) setLoadError(error instanceof ApiError ? error.status : 0);
    });
    return () => controller.abort();
  }, [accountId, attempt, id, token]);

  async function save() {
    if (!post || savingNow.current || saved || text === original) return;
    savingNow.current = true;
    setSaving(true);
    setSaveError('');
    try {
      setSaved(await request<Status>(statusPath(id), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: text }),
      }, token));
    } catch (error) {
      setSaveError(error instanceof ApiError && error.status === 422
        ? t('内容不符合发布要求，请检查字数和正文。', 'Check the post content and character limit.')
        : t('暂时无法保存修改，请重试。', 'Couldn’t save changes. Try again.'));
    } finally { savingNow.current = false; setSaving(false); }
  }

  if (!post) return <Feedback loading={loadError === undefined} message={loadError === undefined ? undefined
    : loadError === 403 || loadError === 404 ? t('这条推文无法编辑', 'This post can’t be edited') : t('暂时无法读取推文', 'Couldn’t load the post')}
    retry={loadError !== undefined && ![403, 404].includes(loadError) ? () => setAttempt(value => value + 1) : undefined} />;

  return <KeyboardAvoidingView style={styles.fill} behavior="padding" keyboardVerticalOffset={header}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
      <TextInput accessibilityLabel={t('推文内容', 'Post text')} value={text} multiline autoFocus editable={!saving && !saved}
        onChangeText={setText} style={[styles.input, { backgroundColor: palette.surface, borderColor: palette.line, color: palette.text }]} />
      {saveError ? <Text accessibilityLiveRegion="polite" style={{ color: palette.text }}>{saveError}</Text> : null}
      <Action label={saving ? t('正在保存…', 'Saving…') : t('保存修改', 'Save changes')} disabled={saving || Boolean(saved) || text === original}
        onPress={() => void save()} />
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 16, gap: 14 },
  input: { minHeight: 180, textAlignVertical: 'top', fontSize: 16, lineHeight: 23, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
});
