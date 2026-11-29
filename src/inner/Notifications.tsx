import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

import { request } from './api';
import type { Account, Status } from './api';
import { disableReplyPush, enableReplyPush, pushBuildReady, pushStatus } from './replyPush';
import { Feedback, t, usePalette } from './ui';

interface Notification {
  id: string;
  type: string;
  account: Account;
  status?: Status;
  created_at: string;
}

export function Notifications({ token, open, active = true }: { token: string; open: (id: string) => void; active?: boolean }) {
  const palette = usePalette();
  const [items, setItems] = useState<Notification[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const focused = useIsFocused() && active;
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushRegistered, setPushRegistered] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string>();

  useEffect(() => {
    let mounted = true;
    if (focused && pushBuildReady) {
      void pushStatus(token).then(status => {
        if (mounted) {
          setPushEnabled(status.enabled);
          setPushRegistered(status.registered);
        }
      }).catch(() => { if (mounted) setPushEnabled(false); });
    }
    return () => { mounted = false; };
  }, [focused, token]);

  async function updatePush(enable: boolean) {
    if (pushBusy) return;
    setPushBusy(true);
    setPushError(undefined);
    try {
      if (enable) {
        if (!await enableReplyPush(token)) {
          setPushError(t('系统通知权限未开启', 'Notification permission is off'));
          return;
        }
      } else await disableReplyPush(token);
      setPushRegistered(enable);
    } catch {
      setPushError(t('暂时无法更新回复通知', 'Couldn’t update reply notifications'));
    } finally {
      setPushBusy(false);
    }
  }

  useEffect(() => {
    if (!focused) return;
    const abort = new AbortController();
    setBusy(true);
    setError(false);
    void request<Notification[]>('/api/v1/notifications?types[]=mention&limit=40', { signal: abort.signal }, token).then(result => {
      if (!abort.signal.aborted) setItems(result);
    }).catch(() => {
      if (!abort.signal.aborted) setError(true);
    }).finally(() => {
      if (!abort.signal.aborted) setBusy(false);
    });
    return () => abort.abort();
  }, [attempt, focused, token]);

  return (
    <FlatList data={items} keyExtractor={item => item.id} windowSize={7} onRefresh={() => setAttempt(attempt + 1)} refreshing={busy && items.length > 0}
      ListHeaderComponent={<View style={[styles.row, { borderBottomColor: palette.line }]}>
        <View style={styles.push}>
          <Text style={{ color: palette.text, flex: 1 }}>{t('系统回复通知', 'Reply notifications')}</Text>
          <Switch accessibilityLabel={t('系统回复通知', 'Reply notifications')} value={pushRegistered}
            disabled={!pushEnabled || pushBusy} onValueChange={enable => void updatePush(enable)} />
        </View>
        {(!pushEnabled || pushError) && <Text style={{ color: palette.secondary }}>
          {pushError ?? t('此版本暂未启用系统推送', 'System push is unavailable in this build')}
        </Text>}
      </View>}
      ListEmptyComponent={!error ? <Feedback loading={busy} message={busy ? undefined : t('还没有回复或提及', 'No replies or mentions yet')} /> : undefined}
      ListFooterComponent={error ? <Feedback message={t('暂时无法加载通知', 'Couldn’t load notifications')} retry={() => setAttempt(attempt + 1)} /> : undefined}
      renderItem={({ item }) => (
        <Pressable accessibilityRole={item.status ? 'button' : undefined}
          onPress={item.status ? () => open(item.status!.id) : undefined}
          style={[styles.row, { borderBottomColor: palette.line, backgroundColor: palette.surface }]}>
          <Text style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>{item.account.display_name || item.account.acct}</Text>
          <Text style={{ color: palette.secondary }}>{[t('提到了你', 'Mentioned you'), item.created_at.slice(0, 10)].join(' · ')}</Text>
        </Pressable>
      )} />
  );
}

const styles = StyleSheet.create({
  push: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  row: { padding: 14, gap: 5, minHeight: 59, borderBottomWidth: StyleSheet.hairlineWidth },
});
