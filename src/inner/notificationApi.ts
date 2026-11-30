import { ApiError, cursorPage, postJson, request } from './api.ts';
import type { Account, Status } from './api.ts';

export type NotificationFilter = 'all' | 'mentions';
export type NotificationVersion = 'grouped' | 'legacy';

interface NotificationGroup {
  group_key: string;
  type: string;
  notifications_count: number;
  most_recent_notification_id: string;
  page_max_id?: string;
  latest_page_notification_at?: string;
  sample_account_ids: string[];
  status_id?: string;
  fallback?: { summary?: string };
}

interface GroupedNotifications {
  accounts: Account[];
  statuses: Status[];
  notification_groups: NotificationGroup[];
}

interface LegacyNotification {
  id: string;
  type: string;
  account: Account;
  status?: Status;
  created_at: string;
}

export interface InboxItem {
  key: string;
  id: string;
  type: string;
  count: number;
  accounts: Account[];
  status?: Status;
  date?: string;
  summary?: string;
}

const supportedTypes = ['mention', 'status', 'reblog', 'follow', 'follow_request', 'favourite', 'poll', 'update', 'quote', 'quoted_update'];
const groupableTypes = ['favourite', 'reblog', 'follow'];
const v2 = '/api/v2/notifications';
const v1 = '/api/v1/notifications';
const markerPath = '/api/v1/markers';

function fromGroups(payload: GroupedNotifications): InboxItem[] {
  const accounts = new Map(payload.accounts.map(account => [account.id, account]));
  const statuses = new Map(payload.statuses.map(status => [status.id, status]));
  return payload.notification_groups.map(group => ({
    key: group.group_key, id: group.page_max_id || group.most_recent_notification_id, type: group.type,
    count: group.notifications_count, date: group.latest_page_notification_at,
    accounts: group.sample_account_ids.flatMap(id => {
      const account = accounts.get(id);
      return account ? [account] : [];
    }),
    status: group.status_id ? statuses.get(group.status_id) : undefined,
    summary: group.fallback?.summary,
  }));
}

export async function notificationPage(filter: NotificationFilter, token: string, signal: AbortSignal, cursor?: string, version?: NotificationVersion) {
  const query = new URLSearchParams({ limit: '30' });
  if (filter === 'mentions') query.append('types[]', 'mention');
  if (version !== 'legacy') {
    const grouped = new URLSearchParams(query);
    for (const type of groupableTypes) grouped.append('grouped_types[]', type);
    for (const type of supportedTypes) grouped.append('supported_types[]', type);
    try {
      const result = await cursorPage<GroupedNotifications>(v2, grouped, cursor, signal, token);
      return { items: fromGroups(result.data), next: result.next, version: 'grouped' as const };
    } catch (failure) {
      if (cursor || !(failure instanceof ApiError) || ![404, 405, 501].includes(failure.status)) throw failure;
    }
  }
  const result = await cursorPage<LegacyNotification[]>(v1, query, cursor, signal, token);
  return { items: result.data.map((item): InboxItem => ({
    key: item.id, id: item.id, type: item.type, count: 1, accounts: [item.account], status: item.status, date: item.created_at,
  })), next: result.next, version: 'legacy' as const };
}

export function notificationUnread(token: string, signal: AbortSignal) {
  return request<{ count: number }>(`${v2}/unread_count?limit=100&grouped_types%5B%5D=favourite&grouped_types%5B%5D=reblog&grouped_types%5B%5D=follow`, { signal }, token);
}

interface Markers {
  notifications?: { last_read_id: string };
}

export async function notificationMarker(token: string, signal: AbortSignal) {
  return (await request<Markers>(`${markerPath}?timeline%5B%5D=notifications`, { signal }, token)).notifications?.last_read_id ?? '0';
}

export async function markNotificationsRead(token: string, id: string) {
  return (await postJson<Markers>(markerPath, { notifications: { last_read_id: id } }, token)).notifications?.last_read_id ?? id;
}

export function newerNotification(id: string, current: string) {
  return /^[1-9]\d*$/.test(id) && (id.length > current.length || (id.length === current.length && id > current));
}

export function mergeInbox(previous: InboxItem[], incoming: InboxItem[]) {
  const result = new Map(previous.map(item => [item.key, item]));
  for (const item of incoming) if (!result.has(item.key)) result.set(item.key, item);
  return [...result.values()];
}
