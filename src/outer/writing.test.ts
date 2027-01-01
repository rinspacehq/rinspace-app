import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../inner/api.ts';
import { choices, createWork, creationKey, creationRoot, checkpoint, formats, kinds, owner, projectUrl, uploadedBookDetails, writingTarget } from './writing.ts';
import type { Call, WritingChoice } from './writing.ts';
import { bridgeName, editorEvent, matchesProject, sessionDocument } from './editorBridge.ts';
import type { PublicEntry } from './api.ts';

const all = choices({ enabled: true, kinds: [...kinds], sourceFormats: [...formats] });
const key = '8fa107f3-8829-4f9d-a323-c43e8f051bad';
const wait = async () => {};
function ready(choice: WritingChoice) {
  return { ...choice, sourceFormat: choice.format, operationId: 'editor-create-' + 'b'.repeat(32), state: 'ready',
    contentId: '54321', openIntent: { mode: 'managed', owner: owner(choice.kind), repository: '54321', ref: 'main' } };
}
test('creation permission and existing work destinations', () => {
  assert.equal(all.length, 6);
  assert.deepEqual(choices({ enabled: true, kinds: ['book'], sourceFormats: ['latex'] }), [{ kind: 'book', format: 'latex' }]);
  assert.deepEqual(choices({ enabled: false, kinds: ['book'], sourceFormats: ['latex'] }), []);
  const book = { id: '7823', type: 'book', authorUid: 'me', book: { kind: 'markdown' } } as PublicEntry;
  assert.deepEqual(writingTarget(book, 'me'), { kind: 'book', id: '7823' });
  assert.equal(writingTarget({ ...book, type: 'blog', editor: 'latex' }, 'me')?.kind, 'article');
  assert.equal(writingTarget(book, 'other'), undefined);
  const upload = { ...book, book: { kind: 'original', pdfUrl: 'file.pdf' } };
  assert.equal(uploadedBookDetails(upload, 'me'), 'https://rinspace.com/books/7823/edit');
  assert.equal(uploadedBookDetails(upload, 'other'), undefined);
  assert.equal(uploadedBookDetails(book, 'me'), undefined);
  assert.equal(uploadedBookDetails({ ...book, book: { kind: 'copyrighted', pdfUrl: 'file' } }, 'me'), undefined);
  for (const patch of [{ type: 'forum' }, { id: 'slug' }, { book: { pdfUrl: 'file.pdf' } },
    { book: { kind: 'copyrighted' } }, { book: { kind: 'external' } }, { authoringState: 'pending' }, { publishStatus: 'repository_pending' }])
    assert.equal(writingTarget({ ...book, ...patch }, 'me'), undefined);
});
for (const choice of all) test(choice.kind + ' ' + choice.format + ' resumes one private draft and enters the right file', async () => {
  let writes = 0;
  const op = ready(choice);
  const call: Call = async <T>(path: string, payload?: object) => {
    if (path.endsWith('/recover')) {
      assert.deepEqual(payload, { idempotencyKey: key });
      throw new ApiError(404);
    }
    if (path === creationRoot) {
      writes++;
      assert.deepEqual(payload, { kind: choice.kind, sourceFormat: choice.format, title: '', excerpt: '',
        publicationStatus: 'draft', visibility: 'private', tagIds: [], coverRef: '', idempotencyKey: key });
      return { ...op, state: 'provisioning' } as T;
    }
    assert.equal(path, creationRoot + '/' + op.operationId);
    return op as T;
  };
  const target = await createWork(call, choice, key, wait);
  assert.equal(writes, 1);
  const url = new URL(projectUrl(target, key));
  assert.equal(url.searchParams.get('owner'), choice.kind === 'book' ? 'b' : 'a');
  assert.equal(url.searchParams.get('start'), choice.kind === 'book' && choice.format === 'markdown' ? 'body' : null);
});
test('remount and network retries cannot fork drafts', async () => {
  const store = new Map<string, string>();
  const adapter = { getItem: async (k: string) => store.get(k) ?? null, setItem: async (k: string, v: string) => { store.set(k, v); } };
  const choice = all[0];
  const start = () => creationKey(adapter, checkpoint('me', choice), () => String(Math.random()));
  const values = await Promise.all([start(), start()]);
  assert.equal(values[0], values[1]);
  assert.equal(await start(), values[0]);
  assert.notEqual(checkpoint('me', choice), checkpoint('other', choice));
  let calls = 0;
  await assert.rejects(createWork(async () => { calls++; throw new ApiError(503); }, choice, key, wait));
  assert.equal(calls, 1);
  await createWork(async <T>(url: string) => {
    assert.equal(url, creationRoot + '/recover'); return ready(choice) as T;
  }, choice, key, wait);
  await assert.rejects(createWork(async <T>() => ({ ...ready(choice), contentId: '54' }) as T, choice, key, wait));
});
test('only the matching top-level managed work can acknowledge saving', () => {
  const work = { kind: 'book' as const, id: '54321' };
  const url = projectUrl(work, key);
  const message = { bridge: bridgeName, channel: key, actor: 'me', type: 'saved', owner: 'b', repository: work.id, state: 'local', request: 9 };
  const check = (from: string, top: string, changes = {}) => editorEvent(from, top, JSON.stringify({ ...message, ...changes }), key, 'me', work);
  assert.equal(check(url, url)?.type, 'saved');
  assert.equal(check('https://rinspace.com', url + '#file')?.type, 'saved');
  for (const other of [url + '&repository=2', url.replace('54321', '99'), url.replace('owner=b', 'owner=a'),
    url.replace('rinspace.com', 'example.com'), url.replace('https:', 'http:'), sessionDocument]) {
    assert.equal(matchesProject(other, work, key), false);
    assert.equal(check(url, other), undefined);
    assert.equal(check(other, url), undefined);
  }
  for (const changes of [{ actor: 'other' }, { repository: '1' }, { state: 'unrecognized' }, { request: 1.5 }, { channel: 'old' }])
    assert.equal(check(url, url, changes), undefined);
});
