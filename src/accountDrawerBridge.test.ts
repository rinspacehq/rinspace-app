import assert from 'node:assert/strict';
import test from 'node:test';

import { accountFromMessage } from './accountDrawerBridge.ts';
import { siteOrigin } from './navigation.ts';

const outer = { type: 'rinspace.account.open', world: 'outer', name: ' 芥子环 ', language: 'zh', dark: true };

test('builds profile links for the two worlds from the signed-in account event', () => {
  assert.deepEqual(accountFromMessage(siteOrigin, JSON.stringify(outer)), {
    name: '芥子环', profilePath: '/me', avatar: undefined, handle: undefined, language: 'zh', dark: true,
  });
  assert.equal(accountFromMessage(`${siteOrigin}/explore?world=inner`, JSON.stringify({
    ...outer, world: 'inner', handle: 'ring_test', path: 'https://example.org',
  }))?.profilePath, '/@ring_test?world=inner');
});

test('rejects messages from other origins and invalid inner-world handles', () => {
  for (const source of ['https://other.example', 'https://rinspace.com@other.example', 'blob:https://rinspace.com/id']) {
    assert.equal(accountFromMessage(source, JSON.stringify(outer)), null);
  }
  for (const handle of ['', 'other@example.org', '/settings', 'test%2Fpath']) {
    assert.equal(accountFromMessage(siteOrigin, JSON.stringify({ ...outer, world: 'inner', handle })), null);
  }
  assert.equal(accountFromMessage(siteOrigin, '{invalid'), null);
  assert.equal(accountFromMessage(siteOrigin, JSON.stringify({ ...outer, avatar: 'file:///secret' }))?.avatar, undefined);
});

test('reserves edge swipe for the host when the web view can go back', () => {
  const swipe = JSON.stringify({ ...outer, world: 'inner', handle: 'ring_test', edgeSwipe: true });
  assert.equal(accountFromMessage(siteOrigin, swipe), null);
  assert.equal(accountFromMessage(siteOrigin, swipe, true)?.handle, 'ring_test');
});
