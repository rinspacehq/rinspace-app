import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { editorEvent, sessionDocument, sessionScript } from './editorBridge.ts';

const channel = '8fa107f3-8829-4f9d-a323-c43e8f051bad';
const actor = '123';
const ticket = 'B'.repeat(43);
const binding = 'A'.repeat(43);
const anon = { status: 'anonymous', csrfToken: 'before', editorBinding: binding };
const member = { status: 'authenticated', csrfToken: 'after', user: { id: actor } };

async function browser(args: Partial<Parameters<typeof sessionScript>[0]>, responses: object[]) {
  const store = new Map<string, string>();
  const calls: { path: string; csrf?: string; body?: string }[] = [];
  const script = sessionScript({ channel, actor, action: 'open', ...args });
  const received = new Promise<string>((resolve, reject) => {
    const window = { ReactNativeWebView: { postMessage: resolve }, top: {} };
    window.top = window;
    runInNewContext(script, {
      window, location: { href: sessionDocument }, navigator: { locks: { request: (_name: string, run: () => Promise<void>) => run() } },
      AbortController, setTimeout, clearTimeout, crypto,
      localStorage: { getItem: store.get.bind(store), setItem: store.set.bind(store), removeItem: store.delete.bind(store) },
      fetch: async (path: string, init: RequestInit) => {
        try {
          assert.equal(init.credentials, 'same-origin');
          assert.equal(init.redirect, 'error');
          assert.ok(path.startsWith('/api/identity/v1/'));
          const headers = new Headers(init.headers);
          assert.ok(!headers.has('Authorization'));
          calls.push({ path: path.slice('/api/identity/v1/'.length), csrf: headers.get('X-Rinspace-CSRF') || undefined, body: init.body?.toString() });
          return { ok: true, json: async () => responses.shift() };
        } catch (error) { reject(error); throw error; }
      },
    });
  });
  const result = await received;
  assert.ok(!result.includes(ticket));
  assert.ok(!Array.from(store.values()).includes(ticket));
  assert.equal(editorEvent('https://example.org', sessionDocument, result, channel, actor), undefined);
  assert.equal(editorEvent(sessionDocument, sessionDocument, result, 'obsolete', actor), undefined);
  return { event: editorEvent(sessionDocument, sessionDocument, result, channel, actor), calls, store };
}

test('a browser binding is exchanged once, only after checking the current browser', async () => {
  assert.equal((await browser({}, [anon])).event?.type, 'binding');
  const { event, calls } = await browser({ ticket, binding }, [anon, member]);
  assert.equal(event?.type, 'session');
  assert.deepEqual(calls.map(c => c.path), ['session', 'editor-session/complete', 'session']);
  assert.equal(calls[1].csrf, 'before');
  assert.deepEqual(JSON.parse(calls[1].body!), { ticket });
  const swapped = await browser({ ticket, binding }, [{ ...anon, editorBinding: 'C'.repeat(43) }]);
  assert.equal(swapped.event?.type, 'failed');
  assert.equal(swapped.calls.length, 1);
});

test('existing sessions refresh and report mismatched actors without automatic logout', async () => {
  const { event, calls, store } = await browser({}, [{ status: 'restoring', csrfToken: 'rotate' }, member]);
  assert.equal(event?.type, 'session');
  assert.deepEqual(calls.map(c => c.path), ['session', 'session/refresh', 'session']);
  assert.equal(calls[1].csrf, 'rotate');
  assert.equal(store.has('rinspace-refresh-request-id'), false);
  const other = await browser({ ticket, binding }, [{ ...member, user: { id: 'other' } }]);
  assert.equal(other.event?.type === 'session' && other.event.actor, 'other');
  assert.equal(other.calls.length, 1);
});

test('logout and explicit switch affect only the matching actor', async () => {
  const { event, calls } = await browser({ action: 'logout' }, [member, anon]);
  assert.equal(event?.type, 'ended');
  assert.deepEqual(calls.map(c => c.path), ['session', 'session/logout', 'session']);
  assert.equal(calls[1].csrf, 'after');
  assert.equal((await browser({ action: 'logout', actor: 'other' }, [member])).calls.length, 1);
  assert.equal((await browser({ action: 'switch' }, [member, anon])).event?.type, 'binding');
});
