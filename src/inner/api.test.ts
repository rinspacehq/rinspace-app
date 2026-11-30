import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountConnections, callbackCode, chooseInnerFeed, followingResumeBound, request, searchInner, timeline, voteInPoll } from './api.ts';
import type { Poll, Status } from './api.ts';
import { nextReaction } from './reactions.ts';
import { markNotificationsRead, mergeInbox, newerNotification, notificationMarker, notificationPage, notificationUnread } from './notificationApi.ts';
import { postSnippet } from './postSnippet.ts';
import { publicationLink, publicationSummary } from './publicationLink.ts';
import { conversationRows } from './conversation.ts';
import { replyPostText, restoreReplyBody } from './reply.ts';
import { fittedTransform, limitPhotoTransform, mediaGap, mediaRows, postPhotos, zoomPhotoAround } from './photos.ts';
import { defaultPollLimits, pollEnded, pollShare, preparePoll } from './polls.ts';

test('resumes at the exact snowflake using an exclusive max_id', () => {
  assert.equal(followingResumeBound('117500807061398108'), '117500807061398109');
  for (const value of [null, '', '0', '01', 'bad', '1e18']) assert.equal(followingResumeBound(value), undefined);
});

test('builds reading cards only for local published article and book metadata', () => {
  const href = 'https://rinspace.com/books/260/read/linear-algebra#section-one';
  assert.deepEqual(publicationLink(`<a href="https://other.example/a/279">Other</a><a href="${href}">Book</a>`),
    { kind: 'book', id: '260', href });
  assert.equal(publicationLink('<a href="https://other.example/books/260">Other</a>'), undefined);
  const prefix = '{"related":{"excerpt":"Other summary"},"id":"260","type":"book","status":"published","title":"Linear Algebra","author":"Alice","excerpt":"Author’s introduction.","body":"';
  assert.deepEqual(publicationSummary(prefix, '260', 'book'), { title: 'Linear Algebra', author: 'Alice', excerpt: 'Author’s introduction.' });
  assert.deepEqual(publicationSummary(prefix.replace('Author’s introduction.', ''), '260', 'book'), { title: 'Linear Algebra', author: 'Alice', excerpt: '' });
  assert.equal(publicationSummary(prefix, '261', 'book'), undefined);
  assert.equal(publicationSummary(prefix.replace('published', 'draft'), '260', 'book'), undefined);
});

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

test('shows locally posted replies under their parents while preserving the server conversation', () => {
  const status = (id: string, parent?: string) => ({ id, in_reply_to_id: parent, account: { acct: `acct-${id}` } }) as Status;
  const context = { ancestors: [status('7'), status('8', '7')], descendants: [status('10', '9'), status('11', '10'), status('12', '9')] };
  const focused = status('9', '8');
  const posted = [status('12', '9'), status('13', '10'), status('14', '13'), status('15', '50')];
  const rows = conversationRows(focused, context, posted);
  assert.deepEqual(rows.map(({ post, parent, indent }) => [post.id, parent?.id, indent]), [
    ['8', '7', 0], ['9', '8', 0], ['10', '9', 0], ['13', '10', 1], ['14', '13', 1], ['11', '10', 1], ['12', '9', 0],
  ]);
  assert.equal(conversationRows(focused, context, undefined, true)[0].post.id, '7');
  assert.deepEqual(conversationRows(focused, context, [status('16', '8')]).slice(0, 3).map(row => row.post.id), ['8', '16', '9']);
});

test('keeps the reply editor body separate from the Mastodon recipient', () => {
  const recipient = '@reader@example.test';
  assert.equal(restoreReplyBody(`${recipient}  写给 @peer`, recipient), ' 写给 @peer');
  assert.equal(restoreReplyBody('@readership 你好', '@reader'), '@readership 你好');
  assert.equal(replyPostText(' 写给 @peer ', recipient), `${recipient} 写给 @peer`);
  assert.equal(replyPostText(`${recipient.toUpperCase()}\n你好`, recipient), `${recipient.toUpperCase()}\n你好`);
  assert.equal(replyPostText('', recipient), recipient);
  assert.equal(replyPostText('补充一下'), '补充一下');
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

test('lays out landscape and portrait previews at their own aspect ratios on the same row', () => {
  const width = 326;
  const [[landscape, portrait]] = mediaRows([4 / 3, 3 / 4], width);
  assert.equal(landscape.height, portrait.height);
  assert.equal(landscape.width / landscape.height, 4 / 3);
  assert.equal(portrait.width / portrait.height, 3 / 4);
  assert.ok(Math.abs(landscape.width + portrait.width + mediaGap - width) < 0.01);
  assert.deepEqual(mediaRows([1, 1, 1], width).map(row => row.length), [3]);
  assert.deepEqual(mediaRows([1, 1, 1, 1], width).map(row => row.length), [2, 2]);
  assert.deepEqual(mediaRows([8, 1 / 4], width), [[{ width, height: width / 8 }], [{ width: 81, height: 324 }]]);
});

test('anchors zoom at the touch point and limits pan to the displayed photo dimensions', () => {
  const viewport = { width: 320, height: 640 };
  const focus = { x: 220, y: 360 };
  assert.deepEqual(zoomPhotoAround(fittedTransform, 2, focus, focus, viewport, 0.5), { x: -60, y: -40, scale: 2 });
  assert.deepEqual(limitPhotoTransform({ x: 800, y: -800, scale: 2 }, viewport, 2), { x: 160, y: 0, scale: 2 });
  assert.deepEqual(limitPhotoTransform({ x: 800, y: 800, scale: 1 }, viewport, 2), fittedTransform);
  assert.equal(limitPhotoTransform({ x: 0, y: 0, scale: 9 }, viewport, 1).scale, 4);
});

test('defaults both signed-in and guest users to trending without losing an explicit selection', () => {
  assert.equal(chooseInnerFeed(undefined, true), 'trending');
  assert.equal(chooseInnerFeed(undefined, false), 'trending');
  assert.equal(chooseInnerFeed('following', true), 'following');
  assert.equal(chooseInnerFeed('following', false), 'trending');
  assert.equal(chooseInnerFeed('live', true), 'live');
});

test('groups the matching sample accounts and statuses and keeps the actual server cursor', async context => {
  const signal = new AbortController().signal;
  context.mock.method(globalThis, 'fetch', async (raw: string, options: RequestInit) => {
    const url = new URL(raw);
    assert.equal(url.pathname, '/api/v2/notifications');
    assert.deepEqual(url.searchParams.getAll('grouped_types[]'), ['favourite', 'reblog', 'follow']);
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer inbox-fixture');
    return Response.json({
      accounts: [{ id: '250', acct: 'tester' }], statuses: [{ id: '500' }],
      notification_groups: [{ group_key: 'favourite-500', type: 'favourite', page_max_id: '120000000000000005',
        most_recent_notification_id: '120000000000000005', sample_account_ids: ['390', '250'],
        notifications_count: 3, status_id: '500', latest_page_notification_at: '2026-11-25T13:42:00Z' }],
    }, { headers: { Link: '<https://rinspace.com/api/v2/notifications?max_id=120000000000000003>; rel="next"' } });
  });
  const page = await notificationPage('all', 'inbox-fixture', signal);
  assert.equal(page.next, '120000000000000003');
  assert.equal(page.items[0].status?.id, '500');
  assert.equal(page.items[0].count, 3);
  assert.equal(page.items[0].accounts[0].acct, 'tester');
  assert.equal(mergeInbox(page.items, page.items).length, 1);
});

test('scopes the mentions filter and falls back only when the grouped endpoint is unavailable', async context => {
  const signal = new AbortController().signal;
  const calls: string[] = [];
  let v2Status = 404;
  context.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = new URL(url);
    calls.push(path.pathname);
    assert.deepEqual(path.searchParams.getAll('types[]'), ['mention']);
    if (path.pathname === '/api/v2/notifications') return Response.json({}, { status: v2Status });
    return Response.json([{ type: 'mention', id: '90', account: { id: '10' } }]);
  });
  const page = await notificationPage('mentions', 'fixture', signal);
  assert.equal(page.version, 'legacy');
  assert.equal(page.items[0].id, '90');
  v2Status = 401;
  await assert.rejects(notificationPage('mentions', 'fixture', signal));
  assert.deepEqual(calls, ['/api/v2/notifications', '/api/v1/notifications', '/api/v2/notifications']);
});

test('retains the precise unread marker across large notification identifiers', async context => {
  const read = '120000000000000003';
  const later = '120000000000000004';
  assert.equal(newerNotification(later, read), true);
  assert.equal(newerNotification(read, later), false);
  assert.equal(newerNotification('x', later), false);
  let saved = read;
  context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const path = new URL(url);
    if (path.pathname.endsWith('/unread_count')) return Response.json({ count: saved === read ? 1 : 0 });
    assert.equal(path.pathname, '/api/v1/markers');
    if (options.method === 'POST') saved = JSON.parse(String(options.body)).notifications.last_read_id;
    else assert.equal(path.searchParams.get('timeline[]'), 'notifications');
    return Response.json({ notifications: { last_read_id: saved } });
  });
  const signal = new AbortController().signal;
  assert.equal(await notificationMarker('fixture', signal), read);
  assert.equal((await notificationUnread('fixture', signal)).count, 1);
  assert.equal(await markNotificationsRead('fixture', later), later);
  assert.equal((await notificationUnread('fixture', signal)).count, 0);
});

test('keeps an HTML post excerpt readable without empty trailing lines', () => {
  assert.equal(postSnippet('<p>Read &amp; reply</p><p>中文<br>正文</p>'), 'Read & reply 中文 正文');
  assert.equal(postSnippet('<p><br> </p>'), '');
  assert.equal(postSnippet('文本 with <strong>formatting</strong>'), '文本 with formatting');
});
