import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callbackCode, request, searchInner, timeline } from './api.ts';
import { nextReaction } from './reactions.ts';

test('accepts only the exact app callback with the matching, unique OAuth state and code', () => {
  const valid = 'com.rinspace.app://oauth?code=fixture-code&state=fixture-state';
  assert.equal(callbackCode(valid, 'fixture-state'), 'fixture-code');
  for (const invalid of [
    valid.replace('oauth?', 'redirect?'),
    valid.replace('oauth?', 'oauth/path?'),
    valid.replace('com.rinspace.app://', 'https://'),
    valid.replace('fixture-state', 'different-state'),
    valid + '&state=fixture-state',
    valid + '&code=other',
    valid + '&error=access_denied',
    valid + '#fragment',
  ]) assert.equal(callbackCode(invalid, 'fixture-state'), null, invalid);
});

test('keeps requests on Rinspace and uses the cursor appropriate to each timeline', async context => {
  const paths: string[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, request: RequestInit) => {
    const target = new URL(url);
    assert.equal(target.origin, 'https://rinspace.com');
    assert.equal(request.credentials, 'omit');
    paths.push(target.pathname + target.search);
    return Response.json([]);
  });
  await assert.rejects(request('//other.example/api'));
  await timeline('trending', '20');
  await timeline('live', '121');
  await timeline('following', '155', undefined, 'test-token');
  await timeline({ kind: 'profile', id: '207', view: 'posts' });
  await timeline({ kind: 'profile', id: '207', view: 'media' }, '125');
  await timeline({ kind: 'tag', name: '数学' });
  assert.deepEqual(paths, [
    '/api/v1/trends/statuses?limit=20&offset=20',
    '/api/v1/timelines/public?limit=20&local=true&max_id=121',
    '/api/v1/timelines/home?limit=20&max_id=155',
    '/api/v1/accounts/207/statuses?limit=20&exclude_replies=true',
    '/api/v1/accounts/207/statuses?limit=20&max_id=125&only_media=true',
    '/api/v1/timelines/tag/%E6%95%B0%E5%AD%A6?limit=20&local=true',
  ]);
});

test('passes the signed-in session to search and keeps keyword and scope on Rinspace', async context => {
  const result = { accounts: [], statuses: [], hashtags: [] };
  context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const path = new URL(url);
    assert.equal(path.origin, 'https://rinspace.com');
    assert.equal(path.pathname, '/api/v2/search');
    assert.equal(path.searchParams.get('q'), '#芥子环 & 主题');
    assert.equal(path.searchParams.get('resolve'), 'false');
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer fixture');
    return Response.json(result);
  });
  assert.deepEqual(await searchInner('#芥子环 & 主题', undefined, 'fixture'), result);
});

test('updates the favourite state and count together and can undo it', () => {
  const previous = { favourites_count: 16, reblogs_count: 2, favourited: false, bookmarked: true };
  const liked = nextReaction(previous, 'favourite');
  assert.equal(liked.enabled, false);
  assert.deepEqual(liked.value, { ...previous, favourites_count: 17, favourited: true });
  assert.deepEqual(nextReaction(liked.value, 'favourite'), { enabled: true, value: previous });
  assert.equal(nextReaction({ ...liked.value, favourites_count: 0 }, 'favourite').value.favourites_count, 0);
});
