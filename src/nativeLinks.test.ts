import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nativeTarget, replyNotificationLink } from './nativeLinks.ts';

test('maps published articles and exact Mastodon snowflake IDs to native screens', () => {
  assert.deepEqual(nativeTarget('https://rinspace.com/a/279/existence-and-density-of-typical-hodge-loci'), { screen: 'Article', id: '279' });
  assert.deepEqual(nativeTarget('https://rinspace.com/p/115575026301880524'), { screen: 'Thread', id: '115575026301880524' });
  assert.deepEqual(nativeTarget('https://rinspace.com/@alice/115575026301880524'), { screen: 'Thread', id: '115575026301880524' });
  assert.deepEqual(nativeTarget('https://rinspace.com/?world=inner'), { screen: 'Home', world: 'inner' });
});

test('reply notifications only open threads on the trusted origin', () => {
  assert.equal(replyNotificationLink('https://rinspace.com/p/115575026301880524'), 'https://rinspace.com/p/115575026301880524');
  for (const url of ['https://rinspace.com/a/279', 'https://other.example/p/1', 'https://rinspace.com/?world=inner', null]) {
    assert.equal(replyNotificationLink(url), undefined);
  }
});

test('book overview and reader links open their distinct native screens', () => {
  assert.deepEqual(nativeTarget('https://rinspace.com/books/631/代数群'), { screen: 'Article', id: '631' });
  assert.deepEqual(nativeTarget('https://rinspace.com/books/631/read'), { screen: 'BookReader', id: '631' });
  assert.deepEqual(nativeTarget('https://rinspace.com/books/631/read/代数群#1-1-%E5%9F%BA%E6%9C%AC%E8%AE%B0%E5%8F%B7'),
    { screen: 'BookReader', id: '631', chapter: '1-1-基本记号' });
});

test('ignores app authorization callbacks, off-site URLs and unclassified paths', () => {
  for (const url of [
    'com.rinspace.app://identity?code=sample', 'https://outside.example/a/279',
    'https://user@rinspace.com/p/9', 'http://rinspace.com/p/9', 'https://rinspace.com/p/09',
    'https://rinspace.com/a/279/slug/unexpected', 'https://rinspace.com/local-client/authorize',
  ]) assert.equal(nativeTarget(url), undefined, url);
});

test('only routes explicit inner profiles and topics into their native screens', () => {
  assert.deepEqual(nativeTarget('https://rinspace.com/@lunifans?world=inner'), { screen: 'Profile', acct: 'lunifans' });
  assert.deepEqual(nativeTarget('https://rinspace.com/@alice%40example.org?world=inner'), { screen: 'Profile', acct: 'alice@example.org' });
  assert.deepEqual(nativeTarget('https://rinspace.com/tags/芥子环?world=inner'), { screen: 'InnerTopic', name: '芥子环' });
  for (const path of ['/@lunifans?world=outer', '/@alice%2Fbob?world=inner',
    '/tags/hi%2Fthere?world=inner', '/tags/%ZZ?world=inner']) {
    assert.equal(nativeTarget(`https://rinspace.com${path}`), undefined, path);
  }
});

test('opens published tag wiki links in the native tag detail', () => {
  assert.deepEqual(nativeTarget('https://rinspace.com/tags/11156/info/代数群'), { screen: 'TagDetail', id: '11156' });
  assert.deepEqual(nativeTarget('https://rinspace.com/tags/芥子环'), { screen: 'TagDetail', id: '芥子环' });
  assert.equal(nativeTarget('https://rinspace.com/tags/11156/edit'), undefined);
  assert.equal(nativeTarget('https://rinspace.com/tags/new'), undefined);
});
