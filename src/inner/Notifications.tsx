import Feather from '@expo/vector-icons/Feather';
import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentProps, ReactElement } from 'react';
import { AppState, FlatList, Image, Linking, Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError, secureUrl } from './api';
import type { Account } from './api';
import { markNotificationsRead, mergeInbox, newerNotification, notificationMarker, notificationPage, notificationUnread } from './notificationApi';
import type { InboxItem, NotificationFilter, NotificationVersion } from './notificationApi';
import { postSnippet } from './postSnippet';
import { disableReplyPush, enableReplyPush, pushBuildReady, pushStatus } from './replyPush';
import { FeedTabs } from './Timeline';
import { Action, Feedback, IconButton, t, usePalette } from './ui';

const filters: { key: NotificationFilter; text: string }[] = [
  { key: 'all', text: t('全部', 'All') }, { key: 'mentions', text: t('提及', 'Mentions') },
];
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function useInboxCount(token: string | undefined, focused: boolean) {
  const [value, setValue] = useState<{ token: string; count: number }>();
  const operation = useRef<AbortController | undefined>(undefined);
  const refresh = useCallback(() => {
    if (!token || !focused || AppState.currentState === 'background') return;
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    void notificationUnread(token, controller.signal).then(result => {
      if (!controller.signal.aborted && Number.isSafeInteger(result.count) && result.count >= 0) setValue({ token, count: result.count });
    }).catch(() => undefined).finally(() => {
      if (operation.current === controller) operation.current = undefined;
    });
  }, [focused, token]);

  useEffect(() => {
    refresh();
    if (!focused || !token) return;
    const listener = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { listener.remove(); operation.current?.abort(); };
  }, [focused, refresh, token]);

  return { count: value?.token === token ? value?.count : undefined, refresh };
}

export function Notifications({ token, accountId, open, profile, authenticate, updateCount, active = true }: {
  token: string; accountId: string; open: (id: string) => void; profile: (acct: string) => void;
  authenticate: () => void; updateCount: () => void; active?: boolean;
}) {
  const palette = usePalette();
  const focused = useIsFocused() && active;
  const [selected, select] = useState<NotificationFilter>('all');
  const [settings, setSettings] = useState(false);
  const [marker, setMarker] = useState<string>();
  const [newest, setNewest] = useState<string>();
  const [markError, setMarkError] = useState(false);
  const [marking, setMarking] = useState(false);
  const writing = useRef(false);

  useEffect(() => {
    if (!focused) return;
    const controller = new AbortController();
    void notificationMarker(token, controller.signal).then(id => {
      if (!controller.signal.aborted) setMarker(current => current && newerNotification(current, id) ? current : id);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [focused, token]);

  async function markRead() {
    if (!newest || !marker || !newerNotification(newest, marker) || writing.current) return;
    writing.current = true;
    setMarking(true);
    setMarkError(false);
    try {
      const latest = await notificationMarker(token, new AbortController().signal);
      const read = newerNotification(newest, latest) ? await markNotificationsRead(token, newest) : latest;
      setMarker(current => current && newerNotification(current, read) ? current : read);
      updateCount();
    } catch {
      setMarkError(true);
    } finally {
      writing.current = false;
      setMarking(false);
    }
  }

  const mark = selected === 'all' && marker && newest && newerNotification(newest, marker) ? (
    <View style={[styles.mark, { borderBottomColor: palette.line, backgroundColor: palette.surface }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: marking }} disabled={marking}
        onPress={() => void markRead()} style={styles.markButton}>
        <Feather name="check" color={palette.accent} size={16} />
        <Text style={{ color: palette.accent }}>{marking ? t('正在标记…', 'Marking…') : t('全部标为已读', 'Mark all as read')}</Text>
      </Pressable>
      {markError && <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>
        {t('暂时无法标记，点按重试', 'Couldn’t mark as read. Tap to retry.')}
      </Text>}
    </View>) : undefined;

  return <View testID="rinspace-inner-inbox" style={styles.fill}>
    <View style={[styles.toolbar, { backgroundColor: palette.surface }]}>
      <View style={styles.fill}><FeedTabs tabs={filters} selected={selected} onSelect={select} /></View>
      <IconButton name="settings" label={t('通知设置', 'Notification settings')} onPress={() => setSettings(true)} />
    </View>
    <View style={styles.fill}>
      {filters.map(({ key }) => <InboxFeed key={key} filter={key} token={token} accountId={accountId} show={key === selected}
        active={focused && key === selected} marker={marker} open={open} profile={profile} authenticate={authenticate}
        onNewest={key === 'all' ? setNewest : undefined} header={key === 'all' ? mark : undefined} />)}
    </View>
    {settings && <PushSettings token={token} close={() => setSettings(false)} />}
  </View>;
}

function InboxFeed({ filter, token, accountId, show, active, marker, open, profile, authenticate, onNewest, header }: {
  filter: NotificationFilter; token: string; accountId: string; show: boolean; active: boolean;
  marker?: string; open: (id: string) => void; profile: (acct: string) => void; authenticate: () => void;
  onNewest?: (id?: string) => void; header?: ReactElement;
}) {
  const palette = usePalette();
  const [items, setItems] = useState<InboxItem[]>();
  const [busy, setBusy] = useState<'first' | 'next'>();
  const [error, setError] = useState<{ status: number; cursor?: string }>();
  const [next, setNext] = useState<string>();
  const operation = useRef<AbortController | undefined>(undefined);
  const version = useRef<NotificationVersion | undefined>(undefined);
  const loaded = useRef<{ token: string; at: number } | undefined>(undefined);

  const load = useCallback(async (cursor?: string) => {
    if (cursor && operation.current) return;
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    setBusy(cursor ? 'next' : 'first');
    setError(undefined);
    try {
      const result = await notificationPage(filter, token, controller.signal, cursor, version.current);
      if (controller.signal.aborted) return;
      version.current = result.version;
      setNext(result.next);
      setItems(previous => cursor ? mergeInbox(previous ?? [], result.items) : result.items);
      if (!cursor) {
        loaded.current = { token, at: Date.now() };
        onNewest?.(result.items.reduce<string | undefined>((id, item) => newerNotification(item.id, id ?? '0') ? item.id : id, undefined));
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError({ status: failure instanceof ApiError ? failure.status : 0, cursor });
    } finally {
      if (operation.current === controller) {
        operation.current = undefined;
        setBusy(undefined);
      }
    }
  }, [filter, onNewest, token]);

  useEffect(() => {
    if (!active) return;
    if (loaded.current?.token !== token || Date.now() - loaded.current.at > 60_000) void load();
    return () => {
      operation.current?.abort();
      operation.current = undefined;
      setBusy(undefined);
    };
  }, [active, load, token]);

  return <View style={[StyleSheet.absoluteFill, !show && styles.hidden]} pointerEvents={show ? 'auto' : 'none'}
    importantForAccessibility={show ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!show}>
    <FlatList testID={`rinspace-inbox-${filter}`} data={items} keyExtractor={item => item.key} windowSize={7}
      style={{ backgroundColor: palette.background }} contentContainerStyle={styles.list} ListHeaderComponent={header}
      onRefresh={() => void load()} refreshing={Boolean(items && busy === 'first')}
      onEndReachedThreshold={0.25} onEndReached={() => { if (active && !error && next && !busy) void load(next); }}
      ListEmptyComponent={error ? undefined : !items ? <Feedback loading /> : <Feedback
        message={filter === 'mentions' ? t('还没有回复或提及', 'No replies or mentions yet') : t('还没有通知', 'No notifications yet')} />}
      ListFooterComponent={error ? <Feedback message={error.status === 401 ? t('登录后查看通知', 'Sign in to view notifications')
        : t('暂时无法加载通知', 'Couldn’t load notifications')}
        retry={error.status === 401 ? authenticate : () => void load(error.cursor)} /> : busy === 'next' ? <Feedback loading /> : undefined}
      renderItem={({ item }) => <NotificationRow item={item} unread={Boolean(marker && newerNotification(item.id, marker))}
        accountId={accountId} open={open} profile={profile} />} />
  </View>;
}

type Icon = ComponentProps<typeof Feather>['name'];

function eventCopy(item: InboxItem, self: string): { icon: Icon; text: string } {
  const first = item.accounts[0];
  const name = first ? first.display_name || first.acct : t('一位用户', 'Someone');
  const others = Math.max(0, item.count - 1);
  const actor = others ? t(`${name} 等 ${item.count} 人`, `${name} and ${others} other${others === 1 ? '' : 's'}`) : name;
  switch (item.type) {
    case 'mention': return item.status?.in_reply_to_account_id === self
      ? { icon: 'message-circle', text: t(`${actor} 回复了你`, `${actor} replied to you`) }
      : { icon: 'at-sign', text: t(`${actor} 提及了你`, `${actor} mentioned you`) };
    case 'favourite': return { icon: 'star', text: t(`${actor} 喜欢了你的推文`, `${actor} liked your post`) };
    case 'reblog': return { icon: 'repeat', text: t(`${actor} 转发了你的推文`, `${actor} boosted your post`) };
    case 'follow': return { icon: 'user-plus', text: t(`${actor} 关注了你`, `${actor} followed you`) };
    case 'follow_request': return { icon: 'user-plus', text: t(`${actor} 想关注你`, `${actor} requested to follow you`) };
    case 'poll': return { icon: 'bar-chart-2', text: t('投票已结束', 'A poll has closed') };
    case 'quote': return { icon: 'message-square', text: t(`${actor} 引用了你的推文`, `${actor} quoted your post`) };
    case 'quoted_update': return { icon: 'edit-2', text: t('你引用的推文已更新', 'A post you quoted was edited') };
    case 'update': return { icon: 'edit-2', text: t(`${actor} 更新了推文`, `${actor} edited a post`) };
    case 'status': return { icon: 'bell', text: t(`${actor} 发布了推文`, `${actor} published a post`) };
    default: return { icon: 'bell', text: t('新通知', 'Notification') };
  }
}

function NotificationRow({ item, unread, accountId, open, profile }: {
  item: InboxItem; unread: boolean; accountId: string; open: (id: string) => void; profile: (acct: string) => void;
}) {
  const palette = usePalette();
  const { icon, text } = eventCopy(item, accountId);
  const first = item.accounts[0];
  const status = item.status;
  const preview = status?.spoiler_text || postSnippet(status?.content || item.summary || '');
  const action = status ? () => open(status.id) : first ? () => profile(first.acct) : undefined;
  const date = item.date ? Date.parse(item.date) : NaN;
  const avatars = item.accounts.slice(0, 3);
  return <View style={[styles.row, { borderColor: palette.line, backgroundColor: unread ? palette.background : palette.surface }]}>
    <Feather name={icon} size={20} color={palette.accent} style={styles.eventIcon} />
    <View style={styles.message}>
      {avatars.length > 0 && <View style={styles.avatars}>
        {avatars.map(account => <NotificationAvatar key={account.id} account={account} profile={profile} />)}
      </View>}
      <Pressable accessibilityRole={action ? 'button' : undefined} onPress={action}
        accessibilityHint={unread ? t('未读', 'Unread') : undefined}
        style={({ pressed }) => [styles.notice, pressed && { opacity: 0.65 }]}>
        <Text style={[styles.label, { color: palette.text }]}>{text}</Text>
        {preview ? <Text style={[styles.preview, { color: palette.secondary }]} numberOfLines={status?.spoiler_text ? 2 : 3}>
          {preview}
        </Text> : undefined}
        {Number.isFinite(date) && <Text style={{ color: palette.secondary, fontSize: 12 }}>{dateFormat.format(date)}</Text>}
      </Pressable>
    </View>
    {unread && <View style={[styles.dot, { backgroundColor: palette.accent }]} />}
  </View>;
}

function NotificationAvatar({ account, profile }: { account: Account; profile: (acct: string) => void }) {
  const palette = usePalette();
  const avatar = secureUrl(account.avatar_static);
  return <Pressable accessibilityRole="button" accessibilityLabel={t(`打开 ${account.display_name || account.acct} 的主页`, `Open ${account.display_name || account.acct}’s profile`)}
    onPress={() => profile(account.acct)} style={styles.avatarButton}>
    {avatar ? <Image source={{ uri: avatar }} style={[styles.avatar, { backgroundColor: palette.line }]} />
      : <View style={[styles.avatar, styles.avatarPlaceholder, { backgroundColor: palette.line }]}>
        <Feather name="user" size={16} color={palette.secondary} />
      </View>}
  </Pressable>;
}

function PushSettings({ token, close }: { token: string; close: () => void }) {
  const palette = usePalette();
  return <Modal transparent animationType="fade" onRequestClose={close}>
    <SafeAreaView style={styles.scrim} edges={['bottom', 'left', 'right']}>
      <Pressable accessibilityLabel={t('关闭', 'Close')} style={StyleSheet.absoluteFill} onPress={close} />
      <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: palette.surface }]}>
        <View style={styles.settingsRow}>
          <Text accessibilityRole="header" style={[styles.settingsTitle, { color: palette.text }]}>{t('通知设置', 'Notification settings')}</Text>
          <IconButton name="x" label={t('关闭', 'Close')} onPress={close} />
        </View>
        <ReplyNotificationSettings token={token} />
      </View>
    </SafeAreaView>
  </Modal>;
}

export function ReplyNotificationSettings({ token }: { token: string }) {
  const palette = usePalette();
  const [enabled, setEnabled] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    let active = true;
    if (pushBuildReady) {
      setBusy(true);
      void pushStatus(token).then(status => {
        if (active) { setEnabled(status.enabled); setRegistered(status.registered); }
      }).catch(reason => {
        if (active) setError(reason instanceof ApiError && reason.status === 404
          ? t('服务器暂未启用系统通知', 'System notifications aren’t enabled on the server')
          : t('暂时无法获取推送设置', 'Couldn’t load push settings'));
      }).finally(() => { if (active) setBusy(false); });
    }
    return () => { active = false; };
  }, [token]);

  async function update(value: boolean) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setDenied(false);
    try {
      if (value) {
        if (!await enableReplyPush(token)) {
          setDenied(true);
          setError(t('系统通知权限未开启', 'Notification permission is off'));
          return;
        }
      } else await disableReplyPush(token);
      setRegistered(value);
    } catch {
      setError(t('暂时无法更新回复通知', 'Couldn’t update reply notifications'));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <View style={styles.settingsRow}>
      <Text style={{ color: palette.text, flex: 1 }}>{t('系统回复通知', 'Reply notifications')}</Text>
      <Switch accessibilityLabel={t('系统回复通知', 'Reply notifications')} value={registered}
        disabled={!enabled || busy} onValueChange={value => void update(value)} />
    </View>
    {(error || (!enabled && !busy)) && <Text style={{ color: palette.secondary }}>
      {error ?? (pushBuildReady ? t('服务器暂未启用系统通知', 'System notifications aren’t enabled on the server')
        : t('此版本支持 App 内通知，系统推送尚未配置。', 'In-app notifications are available. System push hasn’t been configured for this build.'))}
    </Text>}
    {denied && <Action label={t('打开系统设置', 'Open system settings')}
      onPress={() => void Linking.openSettings().catch(() => undefined)} />}
  </>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { opacity: 0 },
  toolbar: { flexDirection: 'row', alignItems: 'center', paddingEnd: 12, gap: 8 },
  list: { width: '100%', maxWidth: 760, alignSelf: 'center' },
  mark: { paddingHorizontal: 14, alignItems: 'flex-end', borderBottomWidth: StyleSheet.hairlineWidth },
  markButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  row: { paddingHorizontal: 15, paddingVertical: 10, minHeight: 66, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 10 },
  eventIcon: { marginTop: 8 },
  message: { flex: 1, minWidth: 0 },
  avatars: { flexDirection: 'row', gap: 3 },
  avatarButton: { width: 44, height: 42, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 32, height: 32, borderRadius: 16 },
  avatarPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  notice: { gap: 5, minHeight: 44, paddingVertical: 3 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  preview: { fontSize: 15, lineHeight: 20 },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 12 },
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0005' },
  sheet: { width: '100%', maxWidth: 600, alignSelf: 'center', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, gap: 9 },
  settingsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  settingsTitle: { fontSize: 19, flex: 1, fontWeight: '700' },
});
