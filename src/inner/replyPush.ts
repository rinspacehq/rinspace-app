import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { request } from './api';
import { replyNotificationLink } from '../nativeLinks';

const endpoint = '/api/v1/rinspace_mobile_push';
const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
let handledReply: string | undefined;

export function pushStatus(token: string) {
  return request<{ enabled: boolean; registered: boolean }>(endpoint, {}, token);
}

export const pushBuildReady = typeof projectId === 'string' && /^[a-f0-9-]{36}$/i.test(projectId);

export async function enableReplyPush(token: string) {
  if (!pushBuildReady) throw new Error('Push project unavailable');
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('replies', {
      name: 'Rinspace replies',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  const current = await Notifications.getPermissionsAsync();
  const permission = current.granted ? current : await Notifications.requestPermissionsAsync();
  if (!permission.granted) return false;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  await request<void>(endpoint, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: data }),
  }, token);
  return true;
}

export function disableReplyPush(token: string) {
  return request<void>(endpoint, { method: 'DELETE' }, token);
}

export function listenToReplies(open: (url: string) => void) {
  let active = true;
  const handle = (response: Notifications.NotificationResponse) => {
    if (!active || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const { identifier, content } = response.notification.request;
    if (identifier === handledReply) return;
    handledReply = identifier;
    const url = replyNotificationLink(content.data?.url);
    if (url) open(url);
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
  };
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  void Notifications.getLastNotificationResponseAsync().then(response => { if (response) handle(response); }).catch(() => undefined);
  return () => { active = false; subscription.remove(); };
}
