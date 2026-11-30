import Feather from '@expo/vector-icons/Feather';
import * as Clipboard from 'expo-clipboard';
import { useNavigation } from '@react-navigation/native';
import { createContext, useContext, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError, postJson } from './api';
import type { Status } from './api';
import type { StackNav } from './Screen';
import { Action, t, usePalette } from './ui';

type PostChanges = {
  account?: string;
  edited: ReadonlyMap<string, Status>;
  muted: ReadonlySet<string>;
};

const empty: PostChanges = { edited: new Map(), muted: new Set() };
const PostChangesContext = createContext({ value: empty, update: (_status: Status) => {}, mute: (_id: string, _muted: boolean) => {} });

export function PostChangesProvider({ account, children }: { account?: string; children: ReactNode }) {
  const [value, setValue] = useState<PostChanges>(empty);
  const current = value.account === account ? value : empty;
  function update(status: Status) {
    setValue(previous => {
      const base = previous.account === account ? previous : empty;
      return { ...base, account, edited: new Map(base.edited).set(status.id, status) };
    });
  }
  function mute(id: string, muted: boolean) {
    setValue(previous => {
      const base = previous.account === account ? previous : empty;
      const next = new Set(base.muted);
      if (muted) next.add(id);
      else next.delete(id);
      return { ...base, account, muted: next };
    });
  }
  return <PostChangesContext.Provider value={{ value: current, update, mute }}>{children}</PostChangesContext.Provider>;
}

export const usePostChanges = () => useContext(PostChangesContext);

export function PostActions({ status, shareUrl, token, accountId, requireAccount, close }: {
  status: Status;
  shareUrl?: string;
  token?: string;
  accountId?: string;
  requireAccount?: () => void;
  close: () => void;
}) {
  const palette = usePalette();
  const navigation = useNavigation<StackNav>();
  const { mute } = usePostChanges();
  const [reporting, setReporting] = useState(false);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const own = status.account.id === accountId;

  function onFailure(reason: unknown) {
    if (reason instanceof ApiError && (reason.status === 401 || reason.status === 403) && requireAccount) {
      close();
      Alert.alert(t('需要重新授权', 'Authorization required'), t('重新登录后可以使用此操作。', 'Sign in again to use this action.'), [
        { text: t('取消', 'Cancel'), style: 'cancel' }, { text: t('登录', 'Sign in'), onPress: requireAccount },
      ]);
      return;
    }
    setError(t('操作未完成，请重试。', 'Couldn’t complete this action. Try again.'));
  }

  function confirmMute() {
    if (!token) { close(); requireAccount?.(); return; }
    const id = status.account.id;
    const path = `/api/v1/accounts/${encodeURIComponent(id)}`;
    async function change(unmute: boolean) {
      if (busy && !unmute) return;
      setBusy(true);
      setError('');
      try {
        await postJson(`${path}/${unmute ? 'unmute' : 'mute'}`, {}, token);
        mute(id, !unmute);
        if (!unmute) {
          close();
          Alert.alert(t('已静音', 'Account muted'), undefined, [
            { text: t('撤销', 'Undo'), onPress: () => void change(true) }, { text: t('确定', 'OK') },
          ]);
        }
      } catch (reason) {
        if (unmute) Alert.alert(t('暂时无法取消静音', 'Couldn’t unmute this account'));
        else onFailure(reason);
      } finally { setBusy(false); }
    }
    Alert.alert(t(`静音 @${status.account.acct}？`, `Mute @${status.account.acct}?`), undefined, [
      { text: t('取消', 'Cancel'), style: 'cancel' }, { text: t('静音', 'Mute'), onPress: () => void change(false) },
    ]);
  }

  async function report() {
    if (!token || busy) return;
    setBusy(true);
    setError('');
    try {
      await postJson('/api/v1/reports', { account_id: status.account.id, status_ids: [status.id], comment: comment.trim(), category: 'other' }, token);
      close();
      Alert.alert(t('举报已提交', 'Report submitted'));
    } catch (reason) { onFailure(reason); }
    finally { setBusy(false); }
  }

  function row(icon: ComponentProps<typeof Feather>['name'], text: string, press: () => void) {
    return <Pressable accessibilityRole="button" disabled={busy} onPress={press} style={[styles.row, { borderBottomColor: palette.line }]}>
      <Feather name={icon} size={18} color={palette.accent} />
      <Text style={{ color: palette.text, fontSize: 16 }}>{text}</Text>
    </Pressable>;
  }

  return <Modal transparent animationType="fade" onRequestClose={busy ? undefined : close}>
    <SafeAreaView style={styles.scrim} edges={['bottom', 'left', 'right']}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('关闭', 'Close')} disabled={busy} onPress={close} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: palette.surface }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{reporting ? t('举报推文', 'Report post') : t('推文选项', 'Post options')}</Text>
        {reporting ? <>
          <Text style={{ color: palette.secondary }}>{t('举报会发送给芥子环管理员。', 'This report goes to Rinspace moderators.')}</Text>
          <TextInput accessibilityLabel={t('补充说明', 'Additional information')} placeholder={t('补充说明（选填）', 'Details (optional)')}
            placeholderTextColor={palette.secondary} style={[styles.input, { color: palette.text, borderColor: palette.line }]}
            multiline maxLength={1000} editable={!busy} value={comment} onChangeText={setComment} />
          <Action label={busy ? t('提交中…', 'Submitting…') : t('提交举报', 'Submit report')} disabled={busy} onPress={() => void report()} />
        </> : <>
          {shareUrl ? row('link', t('复制链接', 'Copy link'), () => {
            void Clipboard.setStringAsync(shareUrl).then(copied => {
              if (!copied) { setError(t('暂时无法复制链接', 'Couldn’t copy link')); return; }
              close();
              Alert.alert(t('已复制链接', 'Link copied'));
            }).catch(onFailure);
          }) : null}
          {own ? row('edit-2', t('编辑推文', 'Edit post'), () => { close(); navigation.push('EditPost', { id: status.id }); }) : <>
            {row('volume-x', t('静音作者', 'Mute author'), confirmMute)}
            {row('flag', t('举报推文', 'Report post'), () => {
              if (!token) { close(); requireAccount?.(); return; }
              setReporting(true);
            })}
          </>}
        </>}
        {error ? <Text accessibilityLiveRegion="polite" style={{ color: palette.text }}>{error}</Text> : null}
      </View>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: '#0008' },
  sheet: { width: '100%', maxWidth: 580, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, gap: 8 },
  title: { fontSize: 19, fontWeight: '700', paddingBottom: 5 },
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  input: { minHeight: 88, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10, textAlignVertical: 'top' },
});
