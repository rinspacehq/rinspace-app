import assert from 'node:assert/strict';
import test from 'node:test';
import { navigationTarget, startUrl } from './navigation.ts';

test('uses the existing PWA launch page and preserves both worlds inside the app', () => {
  assert.equal(startUrl, 'https://rinspace.com/explore?world=inner');
  for (const url of [startUrl, 'https://rinspace.com/a/285#example', 'https://rinspace.com/search?world=inner&q=pdf',
    'https://rinspace.com/editor/', 'blob:https://rinspace.com/2a896592-563f-4c43-919a-24f142fb4c19']) {
    assert.equal(navigationTarget(url), 'site', url);
  }
});

test('opens external links in the system handler and rejects unsafe schemes', () => {
  assert.equal(navigationTarget('https://rinspace.com.example.org/'), 'system');
  assert.equal(navigationTarget('mailto:contact@example.org'), 'system');
  for (const url of ['https://rinspace.com@example.org/', 'http://rinspace.com/', 'file:///tmp/document.pdf',
    'javascript:void(0)', 'blob:https://example.org/local', 'intent://site']) {
    assert.equal(navigationTarget(url), 'blocked', url);
  }
});
