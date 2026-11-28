import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callbackCode, request, timeline } from './api.ts';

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
  assert.deepEqual(paths, [
    '/api/v1/trends/statuses?limit=20&offset=20',
    '/api/v1/timelines/public?limit=20&local=true&max_id=121',
    '/api/v1/timelines/home?limit=20&max_id=155',
  ]);
});
