import { useIsFocused } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { request } from '../inner/api';
import { Action, Feedback, t, usePalette } from '../inner/ui';
import { fromSite } from './api';

type Notice = {
  id: string; message?: string; href?: string; is_read: boolean;
  object_info?: { title?: string; excerpt?: string };
};

export function OuterNotifications({ token, active, open, signIn, onWeb }: {
  token?: string;
  active: boolean;
  open: (url: string) => void;
  signIn: () => void;
  onWeb: () => void;
}) {
  const palette = usePalette();
  const focused = useIsFocused() && active;
  const [items, setItems] = useState<Notice[]>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt(value => value + 1);

  useEffect(() => {
    if (!focused || !token) return;
    const controller = new AbortController();
    setBusy(true);
    setFailed(false);
    void request<{ items: Notice[] }>('/api/notification/page?page=1&page_size=30', { signal: controller.signal }, token)
      .then(response => { if (!controller.signal.aborted) setItems(response.items ?? []); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [attempt, focused, token]);

  if (!token) return <View style={styles.guest}>
    <Feedback message={t('登录后查看表世界通知', 'Sign in to see outer-world notifications')} />
    <Action label={t('登录', 'Sign in')} onPress={signIn} />
    <Pressable accessibilityRole="link" onPress={onWeb} style={styles.web}>
      <Text style={{ color: palette.accent }}>{t('打开网页版通知', 'Open web notifications')}</Text>
    </Pressable>
  </View>;

  return <FlatList data={items} keyExtractor={item => item.id}
    onRefresh={reload} refreshing={busy && Boolean(items?.length)}
    ListEmptyComponent={!failed ? <Feedback loading={busy} message={items && !busy ? t('暂无通知', 'No notifications yet') : undefined} /> : undefined}
    ListFooterComponent={failed ? <Feedback message={t('暂时无法加载通知', 'Couldn’t load notifications')} retry={reload} /> : undefined}
    renderItem={({ item }) => {
      const href = item.href ? fromSite(item.href) : undefined;
      const title = item.message || item.object_info?.title || t('通知', 'Notification');
      return <Pressable accessibilityRole={href ? 'button' : undefined} onPress={href ? () => open(href) : undefined}
        style={[styles.row, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <Text style={{ color: palette.text, fontWeight: item.is_read ? '400' : '600' }}>{title}</Text>
        {item.object_info?.excerpt && <Text numberOfLines={2} style={{ color: palette.secondary }}>{item.object_info.excerpt}</Text>}
      </Pressable>;
    }} />;
}

const styles = StyleSheet.create({
  guest: { alignItems: 'center', gap: 6 },
  web: { minHeight: 44, justifyContent: 'center' },
  row: { padding: 16, gap: 5, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth },
});
