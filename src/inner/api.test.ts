import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountConnections, callbackCode, request, searchInner, timeline, voteInPoll } from './api.ts';
import type { Poll, Status } from './api.ts';
import { nextReaction } from './reactions.ts';
import { conversationRows } from './conversation.ts';
import { fittedTransform, limitPhotoTransform, postPhotos, zoomPhotoAround } from './photos.ts';
import { defaultPollLimits, pollEnded, pollShare, preparePoll } from './polls.ts';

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

test('reads the connection cursor from the server without trusting a new origin or resource', async context => {
  const base = 'https://rinspace.com/api/v1/accounts/117217915071385611/followers';
  let link = `<${base}?limit=30&max_id=63>; rel="next", <${base}?since_id=64>; rel="prev"`;
  const urls: string[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    urls.push(url);
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer fixture');
    return Response.json([], { headers: { Link: link } });
  });
  assert.equal((await accountConnections('117217915071385611', 'followers', undefined, undefined, 'fixture')).next, '63');
  assert.equal((await accountConnections('117217915071385611', 'followers', '63', undefined, 'fixture')).next, undefined);
  for (const invalid of [base.replace('rinspace.com', 'elsewhere.test'), base.replace('followers', 'following')]) {
    link = `<${invalid}?max_id=46>; rel="next"`;
    assert.equal((await accountConnections('117217915071385611', 'followers', undefined, undefined, 'fixture')).next, undefined);
  }
  assert.equal(urls[1], base + '?limit=30&max_id=63');
});

test('votes with option indices and uses voter counts for a multiple-choice result', async context => {
  const poll: Poll = { id: '23', expired: false, expires_at: '2099-07-01T12:00:00Z', multiple: true,
    voters_count: 5, votes_count: 8, options: [{ title: '杭州', votes_count: 4 }, { title: '北京', votes_count: null }] };
  assert.equal(pollShare(poll, poll.options[0]), 80);
  assert.equal(pollShare(poll, poll.options[1]), undefined);
  assert.equal(pollEnded(poll, Date.parse('2099-07-01T12:00:00Z')), true);
  const result = { ...poll, voted: true, own_votes: [0, 1] };
  context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://rinspace.com/api/v1/polls/23/votes');
    assert.equal(options.method, 'POST');
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer voter');
    assert.deepEqual(JSON.parse(String(options.body)), { choices: [0, 1] });
    return Response.json(result);
  });
  assert.deepEqual(await voteInPoll(poll, [0, 1], 'voter'), result);
});

test('checks server poll limits and ignores whitespace around options', () => {
  const poll = { options: [' 增补 ', '重排'], expires_in: 86400, multiple: false };
  assert.deepEqual(preparePoll(poll, defaultPollLimits)?.options, ['增补', '重排']);
  assert.equal(preparePoll({ ...poll, options: ['相同', ' 相同 '] }, defaultPollLimits), undefined);
  assert.equal(preparePoll({ ...poll, expires_in: 20 }, defaultPollLimits), undefined);
  assert.equal(preparePoll(poll, { ...defaultPollLimits, max_characters_per_option: 1 }), undefined);
});

test('keeps the direct parent above the focused post and groups nested replies by their actual parent', () => {
  const status = (id: string, parent?: string) => ({ id, in_reply_to_id: parent, account: { acct: `acct-${id}` } }) as Status;
  const context = { ancestors: [status('7'), status('8', '7')], descendants: [status('10', '9'), status('11', '10'), status('12', '9')] };
  const focused = status('9', '8');
  const posted = status('12', '9');
  const rows = conversationRows(focused, context, posted);
  assert.deepEqual(rows.map(({ post, parent, indent }) => [post.id, parent?.id, indent]), [
    ['8', '7', 0], ['9', '8', 0], ['10', '9', 0], ['11', '10', 1], ['12', '9', 0],
  ]);
  assert.equal(conversationRows(focused, context, undefined, true)[0].post.id, '7');
});

test('keeps the image order and metadata while ignoring unsafe and non-image attachments', () => {
  const safe = { id: '2', type: 'image', url: 'https://rinspace.com/media/example.webp',
    preview_url: 'https://cdn.example.test/example.jpg', description: ' Shared photo ', meta: { original: { width: 2400, height: 1200 } } };
  const photos = postPhotos([
    { ...safe, id: '1', url: 'http://rinspace.com/image.png' }, safe,
    { ...safe, id: '3', type: 'video' }, { ...safe, id: '4', preview_url: 'https://user@example.test/image.png' }, safe,
  ]);
  assert.deepEqual(photos, [
    { id: '2', uri: safe.url, preview: safe.preview_url, description: 'Shared photo', aspect: 2 },
    { id: '4', uri: safe.url, preview: undefined, description: 'Shared photo', aspect: 2 },
  ]);
});

test('anchors zoom at the touch point and limits pan to the displayed photo dimensions', () => {
  const viewport = { width: 320, height: 640 };
  const focus = { x: 220, y: 360 };
  assert.deepEqual(zoomPhotoAround(fittedTransform, 2, focus, focus, viewport, 0.5), { x: -60, y: -40, scale: 2 });
  assert.deepEqual(limitPhotoTransform({ x: 800, y: -800, scale: 2 }, viewport, 2), { x: 160, y: 0, scale: 2 });
  assert.deepEqual(limitPhotoTransform({ x: 800, y: 800, scale: 1 }, viewport, 2), fittedTransform);
  assert.equal(limitPhotoTransform({ x: 0, y: 0, scale: 9 }, viewport, 1).scale, 4);
});
