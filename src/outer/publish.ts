import { File, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';

import { postJson, request } from '../inner/api';
import { fromSite } from './api';
import type { PublicDocument } from './api';

export type DraftPhoto = { id: string; path: string; type: string; name: string };
export type PreparedArticle = Record<string, unknown>;
export type ArticleDraft = { prepared?: PreparedArticle; publishedId?: string; title: string; markdown: string; tags: string; operationId: string; photos: DraftPhoto[]; savedAt: number };
export type PublishResponse = PublicDocument | { submissionId: string; state: string };

function replacePhoto(markdown: string, uri: string, url: string) {
  return markdown.replaceAll(`](${uri})`, `](${url})`);
}

export async function uploadOuterFile(path: string, name: string, type: string, source: 'post' | 'post_attachment' | 'avatar', token: string, signal?: AbortSignal) {
  const body = new FormData();
  body.append('source', source);
  body.append('file', { uri: path, name, type } as unknown as Blob);
  const location = await request<string>('/api/file', { method: 'POST', body, signal }, token);
  const url = typeof location === 'string' ? fromSite(location) : undefined;
  if (!url) throw new Error('Invalid upload response');
  return url;
}

async function render(source: string, title: string, projectRef: string, token: string, progress: (stage: string) => void, signal: AbortSignal) {
  const job = await postJson<{ enabled: boolean; job?: { jobId: string; state: string } }>('/api/render/markdown/jobs',
    { source, title, entrypoint: 'article.md', publishIntent: 'publish', projectRef }, token);
  if (!job.enabled) return;
  const id = job.job?.jobId;
  if (!id) throw new Error('Missing render job');
  for (let poll = 0; poll < 60; poll++) {
    if (signal.aborted) throw new Error('Render wait canceled');
    const status = await request<{ state: string }>(`/api/render/markdown/jobs/${encodeURIComponent(id)}`, { signal }, token);
    if (status.state === 'succeeded') return id;
    if (status.state !== 'queued' && status.state !== 'running') throw new Error('Rendering failed');
    progress(status.state);
    await new Promise<void>(resolve => setTimeout(resolve, 2000));
  }
  throw new Error('Render still pending');
}

export async function publishArticle(
  draft: ArticleDraft, token: string, progress: (key: string) => void, signal: AbortSignal,
  persist: (prepared: PreparedArticle) => Promise<void>,
  project?: PublicDocument,
) {
  const send = (prepared: PreparedArticle) => request<PublishResponse>(
    project ? `/api/content/${encodeURIComponent(project.id)}` : '/api/content',
    { method: project ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(prepared) }, token);
  if (draft.prepared) {
    progress('publishing');
    return send(draft.prepared);
  }
  let source = draft.markdown.trim();
  for (const [index, photo] of draft.photos.entries()) {
    if (signal.aborted) throw new Error('Submission canceled');
    if (!source.includes(`](${photo.path})`)) continue;
    progress(`upload:${index + 1}/${draft.photos.length}`);
    source = replacePhoto(source, photo.path, await uploadOuterFile(photo.path, photo.name, photo.type, 'post', token, signal));
  }
  const sourceFile = new File(Paths.cache, `article-${draft.operationId}.md`);
  sourceFile.write(source);
  try {
    const renderJobId = await render(source, draft.title.trim(), project?.slug ?? '', token, progress, signal);
    progress('publishing');
    const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, source);
    const url = await uploadOuterFile(sourceFile.uri, 'article.md', 'text/markdown', 'post_attachment', token, signal);
    const markdownSource = { filename: 'article.md', mime: 'text/markdown', bytes: sourceFile.size, sha256: hash, url };
    const body = `[[RIN_MARKDOWN_SOURCE]]\n${source}\n[[/RIN_MARKDOWN_SOURCE]]\n\n[[RIN_MARKDOWN_FILE]]\n${JSON.stringify(markdownSource)}\n[[/RIN_MARKDOWN_FILE]]`;
    const prepared = {
      type: 'blog', editor: 'markdown', status: 'published', repositoryStatus: 'published', sourceVisibility: project?.sourceVisibility ?? 'open',
      title: draft.title.trim(), body, tags: draft.tags.split(/[,，]/).map(tag => tag.trim()).filter(Boolean).slice(0, 6),
      idempotencyKey: draft.operationId, markdownSource, renderJobId,
    };
    await persist(prepared);
    if (signal.aborted) throw new Error('Submission canceled');
    return await send(prepared);
  } finally {
    try { if (sourceFile.exists) sourceFile.delete(); } catch {
      // This generated cache file is safe for the operating system to evict.
    }
  }
}
