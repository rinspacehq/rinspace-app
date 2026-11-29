import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

import { commentRequest, commentSessionDocument, commentSessionScript, commentThreads } from './commentApi.ts';
import type { CommentRequest, PublicationComment } from './commentApi.ts';

const article = { id: '265', kind: 'blog' } as const;
const book = { id: '631', kind: 'book' } as const;

test('uses the corresponding article and book comment targets and keeps direct reply identity', () => {
  const { path } = commentRequest({ action: 'list', target: book, order: 'newest', page: 2 });
  assert.deepEqual(Object.fromEntries(new URL(path, commentSessionDocument).searchParams), {
    targetType: 'post', targetId: '631', threaded: 'true', order: 'newest', page: '2', limit: '15',
  });
  assert.deepEqual(commentRequest({
    action: 'create', target: article, body: 'My answer', reply: { id: 7, parentId: 3 },
  }).body, { targetType: 'blog', targetId: 265, body: 'My answer', parentId: 3, replyToCommentId: 7 });
  const items = [{ id: 7, parentId: 3 }, { id: 5 }, { id: 3 }] as PublicationComment[];
  assert.deepEqual(commentThreads(items).map(({ root, replies }) => [root.id, replies.map(reply => reply.id)]), [[5, []], [3, [7]]]);
});

async function bridge(operation: CommentRequest, responses: Response[]) {
  const calls: { path: string; init: RequestInit }[] = [];
  const message = await new Promise<{ id: string; status: number; payload?: unknown }>(resolve => {
    runInNewContext(commentSessionScript('request-id', operation), {
      location: { href: commentSessionDocument },
      window: { ReactNativeWebView: { postMessage: (data: string) => resolve(JSON.parse(data)) } },
      localStorage: { getItem: () => 'test-device' },
      crypto, AbortController, setTimeout, clearTimeout,
      fetch: async (path: string, init: RequestInit) => {
        calls.push({ path, init });
        const response = responses.shift();
        if (!response) throw new Error('Unexpected request');
        return response;
      },
    });
  });
  return { calls, message };
}

test('does not send a write for a signed-out browser session', async () => {
  const { calls, message } = await bridge({ action: 'delete', id: 3 }, [
    Response.json({ status: 'anonymous', csrfToken: 'anonymous-proof' }),
  ]);
  assert.equal(calls.length, 1);
  assert.deepEqual(message, { id: 'request-id', status: 401 });
});

test('restores the browser session before posting and returns only the comment result', async () => {
  const { calls, message } = await bridge({ action: 'create', target: book, body: 'Test comment' }, [
    Response.json({ status: 'restoring', csrfToken: 'old-proof' }),
    Response.json({ status: 'authenticated', user: { id: '99' }, csrfToken: 'new-proof' }),
    Response.json({ id: 3 }, { status: 201 }),
  ]);
  assert.deepEqual(calls.map(({ path }) => path), ['/api/identity/v1/session', '/api/identity/v1/session/refresh', '/api/comments']);
  assert.equal(new Headers(calls[2].init.headers).get('X-Rinspace-CSRF'), 'new-proof');
  assert.equal(calls[2].init.credentials, 'same-origin');
  assert.equal(calls[2].init.redirect, 'error');
  assert.deepEqual(message, { id: 'request-id', status: 201, payload: { id: 3 } });
});

test('the account probe sends only the public identity reference', async () => {
  const { message } = await bridge({ action: 'viewer' }, [
    Response.json({ status: 'authenticated', user: { id: '99', phone: 'private' }, csrfToken: 'proof' }),
  ]);
  assert.deepEqual(message, { id: 'request-id', status: 200, payload: { id: '99' } });
});
