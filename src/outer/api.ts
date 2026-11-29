import { request } from '../inner/api.ts';
import { siteOrigin } from '../navigation.ts';

export interface PublicEntry {
  id: string;
  type: string;
  title: string;
  author: string;
  authorAvatar?: string;
  authorUid?: string;
  sourceVisibility?: string;
  status?: string;
  publishedAt?: string;
  createdAt?: string;
  contentUpdatedAt?: string;
  updatedAt?: string;
  excerpt: string;
  tags: string[];
  tag_items?: { tag_id: string; display_name?: string; slug_name: string }[];
  coverUrl?: string;
  readCount: number;
  commentCount: number;
  likeCount?: number;
  favoriteCount?: number;
  shareCount?: number;
  book?: { bookTitle?: string; seriesTitle?: string; numberOfPages?: number };
  bookRating?: { averageScore?: number; reviewCount?: number };
  editor?: string;
}

export interface PublicDocument extends PublicEntry {
  slug: string;
  body: string;
  markdownServerRender?: boolean;
  publicationPending?: boolean;
  publicVersion?: string;
}

interface FeedResponse {
  stream: PublicEntry[];
}

export type OuterMode = 'hot' | 'latest' | 'following' | 'my';
export const pageSize = 15;

export async function outerFeed(mode: OuterMode, page: number, signal?: AbortSignal, token?: string) {
  const query = new URLSearchParams({ mode, page: String(page), size: String(pageSize) });
  return (await request<FeedResponse>(`/api/feed?${query}`, { signal }, token)).stream;
}

export function outerDocument(id: string, signal?: AbortSignal, token?: string) {
  return request<PublicDocument>(`/api/content/${encodeURIComponent(id)}`, { signal }, token);
}

export function contentUrl(entry: Pick<PublicEntry, 'id' | 'type'>) {
  const kind: Record<string, string> = { blog: 'a', book: 'books', question: 'questions', forum: 'discussions', announcement: 'announcements', status: 'statuses' };
  return `${siteOrigin}/${kind[entry.type] ?? 'a'}/${encodeURIComponent(entry.id)}`;
}

export function fromSite(url: string) {
  try {
    const result = new URL(url, siteOrigin);
    if (result.protocol === 'https:' && !result.username && !result.password) return result.toString();
  } catch {
    // Broken URL in content.
  }
  return undefined;
}

export function markedSection(body: string, name: string) {
  const start = `[[${name}]]`;
  const offset = body.indexOf(start);
  if (offset === -1) return '';
  const end = body.indexOf(`[[/${name}]]`, offset + start.length);
  return end < 0 ? '' : body.slice(offset + start.length, end).trim();
}
