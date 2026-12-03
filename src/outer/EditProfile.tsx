import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError } from '../inner/api';
import { Action, Feedback, t, usePalette } from '../inner/ui';
import { AccountAvatar } from '../shell/AccountAvatar';
import { AccountPage } from '../shell/AccountSettings';
import { outerAccountProfile, outerProfileAvatar, updateOuterProfile } from './api';
import type { OuterAccountProfile } from './api';
import { uploadOuterFile } from './publish';

const photoTypes: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

export function EditOuterProfile({ profile, getToken, saved }: {
  profile: OuterAccountProfile;
  getToken: () => Promise<string | undefined>;
  saved: (profile: OuterAccountProfile) => void;
}) {
  const palette = usePalette();
  const [name, setName] = useState(profile.display_name);
  const [bio, setBio] = useState(profile.bio ?? '');
  const [photo, setPhoto] = useState<{ uri: string; mime: string; extension: string }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [selecting, setSelecting] = useState(false);
  const running = useRef<AbortController | undefined>(undefined);
  const uploaded = useRef<{ uri: string; url: string } | undefined>(undefined);
  useEffect(() => () => running.current?.abort(), []);

  async function pickPhoto() {
    setSelecting(true);
    setError(undefined);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8,
      });
      const asset = result.assets?.[0];
      if (!asset) return;
      const mime = asset.mimeType || 'image/jpeg';
      const extension = photoTypes[mime];
      if (!extension) {
        setError(t('请选择 JPG、PNG、WebP 或 GIF 图片。', 'Choose a JPG, PNG, WebP or GIF image.'));
        return;
      }
      setPhoto({ uri: asset.uri, mime, extension });
    } catch {
      setError(t('暂时无法打开相册。', 'Couldn’t open your photos.'));
    } finally {
      setSelecting(false);
    }
  }

  async function save() {
    if (running.current) return;
    const displayName = name.trim();
    const bytes = encodeURIComponent(displayName.replace(/[\uD800-\uDFFF]/gu, '\uFFFD')).replace(/%[\da-f]{2}/gi, 'x').length;
    if (displayName !== profile.display_name && (bytes < 2 || bytes > 30)) {
      setError(t('昵称过短或过长，请调整后再试。', 'Try a shorter or longer display name.'));
      return;
    }
    const controller = new AbortController();
    running.current = controller;
    setSaving(true);
    setError(undefined);
    try {
      const token = await getToken();
      if (!token) throw new ApiError(401);
      const current = await outerAccountProfile(token, controller.signal);
      if (!current || current.id !== profile.id) throw new ApiError(401);
      let avatar: string | undefined;
      if (photo) {
        avatar = uploaded.current?.uri === photo.uri ? uploaded.current.url : await uploadOuterFile(
          photo.uri, `avatar.${photo.extension}`, photo.mime, 'avatar', token, controller.signal,
        );
        uploaded.current = { uri: photo.uri, url: avatar };
      }
      const next = await updateOuterProfile(token, controller.signal, current, {
        displayName: displayName === profile.display_name ? undefined : displayName,
        bio: bio === (profile.bio ?? '') ? undefined : bio,
        avatar,
      });
      if (next.id !== profile.id) throw new Error('Unexpected profile');
      if (!controller.signal.aborted) saved(next);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof ApiError && reason.status === 401
        ? t('登录已过期，请重新登录。', 'Your session expired. Sign in again.')
        : t('暂时无法保存，请重试。', 'Couldn’t save your profile. Try again.'));
    } finally {
      running.current = undefined;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  const inputStyle = [styles.input, { color: palette.text, borderColor: palette.line, backgroundColor: palette.surface }];
  const changed = Boolean(photo || name.trim() !== profile.display_name || bio !== (profile.bio ?? ''));
  return <AccountPage testID="rinspace-outer-profile-edit">
    <Pressable accessibilityRole="button" disabled={saving || selecting} style={styles.photo} onPress={() => void pickPhoto()}>
      <AccountAvatar uri={photo?.uri || outerProfileAvatar(profile)} name={name} size={80} />
      <Text style={{ color: palette.accent, fontWeight: '600' }}>{t('更换头像', 'Change profile photo')}</Text>
    </Pressable>
    <View style={styles.field}>
      <Text style={{ color: palette.text }}>{t('昵称', 'Display name')}</Text>
      <TextInput style={inputStyle} accessibilityLabel={t('昵称', 'Display name')} value={name} onChangeText={setName} editable={!saving} maxLength={30} />
    </View>
    <View style={styles.field}>
      <Text style={{ color: palette.text }}>{t('简介', 'Bio')}</Text>
      <TextInput style={[inputStyle, styles.bio]} accessibilityLabel={t('简介', 'Bio')} value={bio} onChangeText={setBio} editable={!saving} multiline />
    </View>
    {error && <Feedback message={error} />}
    <Action label={saving ? t('保存中', 'Saving') : t('保存', 'Save')} onPress={() => void save()}
      disabled={!changed || saving || selecting} />
  </AccountPage>;
}

const styles = StyleSheet.create({
  photo: { alignSelf: 'center', alignItems: 'center', gap: 10, paddingVertical: 12 },
  field: { gap: 6 },
  input: { minHeight: 48, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, fontSize: 16 },
  bio: { minHeight: 104, paddingVertical: 12, textAlignVertical: 'top' },
});
