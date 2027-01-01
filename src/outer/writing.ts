import { ApiError } from '../inner/api.ts';
import { siteOrigin } from '../navigation.ts';
import type { PublicEntry } from './api.ts';

export const formats = ['markdown', 'latex', 'typst'] as const;
export const kinds = ['article', 'book'] as const;
export type WorkKind = typeof kinds[number];
export type WritingChoice = { kind: WorkKind; format: typeof formats[number] };
export type WritingTarget = { kind: WorkKind; id: string; firstChapter?: boolean };
export interface WritingCapability {
  enabled: boolean; kinds: string[]; sourceFormats: string[];
}
export const creationRoot = '/rinspace/api/editor/v1/project-creations';
export type Call = <T>(path: string, body?: object) => Promise<T>;
const contentId = /^[1-9][0-9]{0,18}$/;
export const owner = (kind: WorkKind) => kind === 'book' ? 'b' : 'a';

export function writingTarget(work: PublicEntry, actor?: string): WritingTarget | undefined {
  if (!actor || actor !== (work.authorUid || work.authorId) || !contentId.test(work.id) ||
    (work.authoringState && work.authoringState !== 'ready') || work.publishStatus === 'repository_pending') return;
  if (work.type === 'blog') return { kind: 'article', id: work.id };
  if (work.type !== 'book' || work.book?.kind === 'copyrighted' || work.book?.kind === 'external' || work.book?.pdfUrl ||
    (!work.book && work.authoringState !== 'ready')) return;
  return { kind: 'book', id: work.id };
}

export function uploadedBookDetails(work: PublicEntry, actor?: string) {
  if (actor && actor === (work.authorUid || work.authorId) && contentId.test(work.id) && work.type === 'book' &&
    work.book?.pdfUrl && work.book.kind !== 'copyrighted') return siteOrigin + '/books/' + work.id + '/edit';
}

export function choices(capability: WritingCapability): WritingChoice[] {
  if (!capability.enabled || !Array.isArray(capability.kinds) || !Array.isArray(capability.sourceFormats)) return [];
  return kinds.filter(k => capability.kinds.includes(k)).flatMap(kind =>
    formats.filter(f => capability.sourceFormats.includes(f)).map(format => ({ kind, format })));
}

type Operation = {
  operationId: string; contentId: string; kind: string; sourceFormat: string; state: string; retryable?: boolean;
  openIntent?: { mode: string; owner: string; repository: string; ref: string };
};

export function checkpoint(actor: string, selection: WritingChoice) {
  return ['@rinspace/writing/v1', actor, selection.kind, selection.format].join('/');
}

type KeyStore = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
const pending = new Map<string, Promise<string>>();
// A remount, retry or suspended request must resume the same work.
export function creationKey(store: KeyStore, key: string, uuid: () => string) {
  const running = pending.get(key);
  if (running) return running;
  const result = (async () => {
    const previous = await store.getItem(key);
    if (previous) return previous;
    const value = uuid();
    await store.setItem(key, value);
    return value;
  })().finally(() => pending.delete(key));
  pending.set(key, result);
  return result;
}

export async function createWork(call: Call, choice: WritingChoice, key: string,
  wait: (ms: number) => Promise<void>): Promise<WritingTarget> {
  const { kind, format } = choice;
  const submit = () => call<Operation>(creationRoot, {
    kind, sourceFormat: format, title: '', excerpt: '', visibility: 'private', publicationStatus: 'draft',
    coverRef: '', tagIds: [], idempotencyKey: key,
  });
  let operation: Operation;
  try {
    operation = await call<Operation>(creationRoot + '/recover', { idempotencyKey: key });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
    operation = await submit();
  }
  const { operationId, contentId: id } = operation;
  for (let i = 0; i < 25; i++) {
    if (!/^editor-create-[a-f0-9]{32}$/.test(operationId) || operation.operationId !== operationId ||
      !contentId.test(id) || operation.contentId !== id || operation.kind !== kind || operation.sourceFormat !== format)
      throw new Error('Unexpected creation result');
    if (operation.state === 'ready') {
      const open = operation.openIntent;
      if (open?.mode !== 'managed' || open.owner !== owner(kind) || open.repository !== id || open.ref !== 'main')
        throw new Error('Unexpected project');
      return { kind, id, firstChapter: kind === 'book' && format === 'markdown' };
    }
    if (i === 0 && operation.retryable && ['retryable_failure', 'reconciliation_required'].includes(operation.state)) {
      operation = await submit();
      continue;
    }
    if (!['validating', 'provisioning', 'awaiting_source_activation'].includes(operation.state)) break;
    await wait(Math.min(500 + i * 250, 2400));
    operation = await call<Operation>(creationRoot + '/' + operationId);
  }
  throw new Error('Creation pending');
}

export function projectUrl(target: WritingTarget, channel: string) {
  if (!contentId.test(target.id)) throw new Error('Invalid work number');
  const query = new URLSearchParams({
    mode: 'managed', owner: owner(target.kind), repository: target.id, ref: 'main', appWriter: channel,
  });
  if (target.kind === 'book' && target.firstChapter) query.set('start', 'body');
  return siteOrigin + '/editor/?' + query;
}
