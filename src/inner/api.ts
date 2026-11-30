import { siteOrigin } from '../navigation.ts';

export const oauthRedirect = 'com.rinspace.app://oauth';
export const scopes = 'read:accounts read:statuses read:bookmarks read:notifications read:follows read:search write:statuses write:media write:favourites write:bookmarks write:follows write:mutes write:reports';

export interface Account {
  id: string;
  acct: string;
  username: string;
  display_name: string;
  avatar_static: string;
  url: string;
  note?: string;
  header_static?: string;
  header_description?: string;
  show_media?: boolean;
  followers_count?: number;
  following_count?: number;
  statuses_count?: number;
  source?: { privacy: 'public' | 'unlisted' | 'private' | 'direct' };
}

export type AttachmentDimensions = { width?: number; height?: number; aspect?: number };

export interface Attachment {
  id: string;
  type: string;
  url: string | null;
  preview_url: string | null;
  description: string | null;
  meta?: { original?: AttachmentDimensions; small?: AttachmentDimensions };
}

export interface Poll {
  id: string;
  expires_at: string | null;
  expired: boolean;
  multiple: boolean;
  votes_count: number;
  voters_count: number | null;
  voted?: boolean;
  own_votes?: number[];
  options: { title: string; votes_count: number | null }[];
}

export interface Status {
  id: string;
  account: Account;
  content: string;
  created_at: string;
  edited_at?: string | null;
  url: string | null;
  card?: { url: string; title: string; description?: string; author_name?: string } | null;
  sensitive: boolean;
  language?: string | null;
  spoiler_text: string;
  media_attachments: Attachment[];
  in_reply_to_id?: string | null;
  in_reply_to_account_id?: string | null;
  replies_count: number;
  reblogs_count: number;
  favourites_count: number;
  favourited?: boolean;
  reblogged?: boolean;
  bookmarked?: boolean;
  visibility: 'public' | 'unlisted' | 'private' | 'direct';
  reblog: Status | null;
  poll?: Poll | null;
  quote?: { quoted_status?: Status | null; state: string } | null;
}

export type Feed = 'trending' | 'live' | 'following';

export function chooseInnerFeed(selection: Feed | undefined, signedIn: boolean): Feed {
  return selection && (signedIn || selection !== 'following') ? selection : 'trending';
}

export function followingResumeBound(id: string | null) {
  return id && /^[1-9]\d{0,18}$/.test(id) ? (BigInt(id) + 1n).toString() : undefined;
}
export type ProfileView = 'posts' | 'replies' | 'media';
export type StatusFeed = Feed | { kind: 'profile'; id: string; view: ProfileView } | { kind: 'tag'; name: string };

export interface AppRegistration {
  client_id: string;
  client_secret: string;
}

export interface PollLimits {
  max_options: number;
  max_characters_per_option: number;
  min_expiration: number;
  max_expiration: number;
}

export interface InstanceLimits {
  configuration: {
    statuses: { max_characters: number; max_media_attachments: number; characters_reserved_per_url: number };
    media_attachments: { image_size_limit: number; supported_mime_types: string[] };
    polls?: PollLimits;
  };
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

async function requestWithHeaders<T>(path: string, options: RequestInit, token?: string) {
  const url = new URL(path, siteOrigin);
  if (!path.startsWith('/') || url.origin !== siteOrigin) throw new Error('Invalid API path');
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timeout = setTimeout(cancel, 20_000);
  options.signal?.addEventListener('abort', cancel);
  if (options.signal?.aborted) cancel();
  try {
    const response = await fetch(url.toString(), { ...options, headers, credentials: 'omit', signal: controller.signal });
    if (!response.ok) throw new ApiError(response.status);
    const data = (response.status === 204 ? undefined : await response.json()) as T;
    return { data, headers: response.headers };
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', cancel);
  }
}

export async function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  return (await requestWithHeaders<T>(path, options, token)).data;
}

export type AccountConnection = 'followers' | 'following';

export async function cursorPage<T>(path: string, query: URLSearchParams, cursor?: string, signal?: AbortSignal, token?: string) {
  const params = new URLSearchParams(query);
  if (cursor) params.set('max_id', cursor);
  const { data, headers } = await requestWithHeaders<T>(`${path}?${params}`, { signal }, token);
  const link = headers.get('Link')?.match(/<([^>]+)>\s*;\s*rel="next"/i)?.[1];
  let next: string | undefined;
  if (link) {
    try {
      const url = new URL(link, siteOrigin);
      const maxId = url.searchParams.get('max_id');
      if (url.origin === siteOrigin && !url.username && !url.password && url.pathname === path && maxId !== cursor && /^[1-9]\d*$/.test(maxId ?? '')) {
        next = maxId ?? undefined;
      }
    } catch {
      // Stop at the current page if the server sends an invalid link.
    }
  }
  return { data, next };
}

export async function accountConnections(id: string, kind: AccountConnection, cursor?: string, signal?: AbortSignal, token?: string) {
  const path = `/api/v1/accounts/${encodeURIComponent(id)}/${kind}`;
  const { data, next } = await cursorPage<Account[]>(path, new URLSearchParams({ limit: '30' }), cursor, signal, token);
  return { accounts: data, next };
}

export function voteInPoll(poll: Poll, choices: number[], token: string) {
  return postJson<Poll>(`/api/v1/polls/${encodeURIComponent(poll.id)}/votes`, { choices }, token);
}

export function postJson<T>(path: string, body: object, token?: string, headers?: Record<string, string>) {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }, token);
}

export function timeline(feed: StatusFeed, cursor?: string, signal?: AbortSignal, token?: string) {
  const paths = {
    trending: '/api/v1/trends/statuses',
    live: '/api/v1/timelines/public',
    following: '/api/v1/timelines/home',
  };
  const query = new URLSearchParams({ limit: '20' });
  if (feed === 'trending') query.set('offset', cursor ?? '0');
  if (feed === 'live') query.set('local', 'true');
  if (feed !== 'trending' && cursor) query.set('max_id', cursor);
  let path: string;
  if (typeof feed === 'string') path = paths[feed];
  else if (feed.kind === 'profile') {
    path = `/api/v1/accounts/${encodeURIComponent(feed.id)}/statuses`;
    if (feed.view === 'posts') query.set('exclude_replies', 'true');
    if (feed.view === 'media') query.set('only_media', 'true');
  } else {
    path = `/api/v1/timelines/tag/${encodeURIComponent(feed.name)}`;
    query.set('local', 'true');
  }
  return request<Status[]>(`${path}?${query}`, { signal }, token);
}

export function searchInner(q: string, signal?: AbortSignal, token?: string) {
  const query = new URLSearchParams({ q, limit: '20', resolve: 'false' });
  return request<{ accounts: Account[]; statuses: Status[]; hashtags: { name: string }[] }>(`/api/v2/search?${query}`, { signal }, token);
}

export function statusPath(id: string) {
  return `/api/v1/statuses/${encodeURIComponent(id)}`;
}

export function statusContent(status: Status) {
  return status.reblog ?? status;
}

export function secureUrl(value?: string | null) {
  try {
    const url = new URL(value ?? '');
    if (url.protocol === 'https:' && !url.username && !url.password) return url.toString();
  } catch {
    // Unsupported or incomplete link.
  }
  return undefined;
}

export function callbackCode(rawUrl: string, state: string) {
  try {
    const url = new URL(rawUrl);
    const target = new URL(oauthRedirect);
    if (url.protocol !== target.protocol || url.host !== target.host || url.pathname !== target.pathname
      || url.username || url.password || url.hash
      || url.searchParams.getAll('state').length !== 1 || url.searchParams.get('state') !== state
      || url.searchParams.has('error') || url.searchParams.getAll('code').length !== 1) return null;
    return url.searchParams.get('code') || null;
  } catch {
    return null;
  }
}

export function mergeStatuses(previous: Status[], next: Status[]) {
  return [...new Map([...previous, ...next].map(status => [status.id, status])).values()];
}
