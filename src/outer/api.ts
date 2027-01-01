import { request } from '../inner/api.ts';
import { siteOrigin } from '../navigation.ts';

export interface PublicEntry {
  authoringState?: string;
  publishStatus?: string;
  id: string;
  type: string;
  title: string;
  author: string;
  authorAvatar?: string;
  authorId?: string;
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
  book?: { kind?: string; bookTitle?: string; seriesTitle?: string; numberOfPages?: number; authors?: string[]; publisher?: string;
    isbn?: string; publicationDate?: string; pdfUrl?: string; toc?: { title: string; level?: number }[] };
  bookRating?: { averageScore?: number; reviewCount?: number };
  editor?: string;
}

export interface PublicDocument extends PublicEntry {
  slug: string;
  body: string;
  searchDescription?: string;
  markdownServerRender?: boolean;
  publicationPending?: boolean;
  publicVersion?: string;
  repositorySource?: { url?: string };
  publicationPdf?: { version: string; sha256: string };
}

export type BookChapter = { id: string; text: string; level: number };
export type BookPage = {
  post: Pick<PublicDocument, 'title' | 'book' | 'publicationPdf'>;
  page: BookChapter & { html: string };
  toc: BookChapter[];
  previous?: BookChapter;
  next?: BookChapter;
  pageIndex?: number;
  pageCount?: number;
};
export type BookReview = { id: string; author: string; title?: string; body?: string; score: number };
export type PublicTag = {
  tag_id: string; displayName?: string; name?: string; slug_name?: string;
  html?: string; parsedText?: string; excerpt?: string; usage_excerpt?: string; publicationPdf?: PublicDocument['publicationPdf'];
};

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

export interface OuterAccountProfile {
  id: string;
  display_name: string;
  username: string;
  bio?: string;
  avatar?: { custom?: string; gravatar?: string };
  cover_url?: string;
  website?: string;
  location?: string;
  about_html?: string;
}

export function outerAccountProfile(token: string, signal: AbortSignal) {
  return request<OuterAccountProfile | null>('/api/user/info', { signal }, token);
}

export function outerProfileAvatar(profile?: OuterAccountProfile) {
  for (const value of [profile?.avatar?.custom, profile?.avatar?.gravatar]) {
    const source = value?.trim();
    if (!source) continue;
    if (/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(source)) return source;
    const url = fromSite(source);
    if (url) return url;
  }
}

export function updateOuterProfile(token: string, signal: AbortSignal, current: OuterAccountProfile, changes: {
  displayName?: string;
  bio?: string;
  avatar?: string;
}) {
  return request<OuterAccountProfile>('/api/user/info', {
    method: 'PUT', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      display_name: changes.displayName ?? current.display_name,
      avatar: { ...current.avatar, custom: changes.avatar ?? current.avatar?.custom },
      cover_url: current.cover_url,
      bio: changes.bio ?? current.bio,
      website: current.website,
      location: current.location,
      about_html: current.about_html,
    }),
  }, token);
}

export type CollectionFolder = { id: string; name: string; itemCount: number };

export function outerCollectionFolder(token: string, signal: AbortSignal, folderId?: string) {
  const query = folderId ? `?${new URLSearchParams({ folderId })}` : '';
  return request<{ children: CollectionFolder[]; items: { collectionId: string; item: PublicEntry }[] }>(
    `/api/collection/folders${query}`, { signal }, token);
}

export async function myContentPage(token: string, page: number, size: number, signal: AbortSignal, filter: {
  type: 'blog' | 'book'; username: string;
}) {
  const query = new URLSearchParams({ ...filter, page: String(page), size: String(size), include_drafts: 'true' });
  return (await request<{ items: PublicEntry[] }>(`/api/content?${query}`, { signal }, token)).items;
}

export function outerBookPage(id: string, signal: AbortSignal, section?: string) {
  const query = section ? `?${new URLSearchParams({ section })}` : '';
  return request<BookPage>(`/api/books/${encodeURIComponent(id)}/read${query}`, { signal });
}

export function outerBookReviews(id: string, signal: AbortSignal) {
  return request<{ items: BookReview[]; rating: NonNullable<PublicEntry['bookRating']> }>(
    `/api/books/${encodeURIComponent(id)}/reviews?order=hot`, { signal },
  );
}

export function outerTag(id: string, signal: AbortSignal) {
  const query = new URLSearchParams({ [/^\d+$/.test(id) ? 'tag_id' : 'tag_name']: id });
  return request<PublicTag>(`/api/tag?${query}`, { signal });
}

export function publicationPdfUrl(entry: Pick<PublicDocument, 'id' | 'type' | 'publicationPdf'>) {
  const edition = entry.publicationPdf;
  if (!edition || !/^[1-9]\d{0,18}$/.test(entry.id) || typeof edition.version !== 'string' ||
    !edition.version || !/^[a-f0-9]{64}$/.test(edition.sha256)) return undefined;
  const kind = entry.type === 'book' || entry.type === 'tag' ? entry.type : 'article';
  const query = new URLSearchParams({ version: edition.version, sha256: edition.sha256 });
  return `${siteOrigin}/reader/pdf/publication/${kind}/${entry.id}?${query}`;
}

export function repositorySourceUrl(entry: PublicDocument) {
  if (!entry.repositorySource?.url) return undefined;
  const source = fromSite(entry.repositorySource.url);
  if (!source) return undefined;
  const url = new URL(source);
  if (url.origin !== siteOrigin || !/^\/repos\/[ab]\/\d+\/raw\/commit\//.test(url.pathname)) return undefined;
  url.pathname = url.pathname.replace('/raw/commit/', '/src/commit/');
  return url.toString();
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
