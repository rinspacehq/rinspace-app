import assert from 'node:assert/strict';
import test from 'node:test';

import { writerMessage, writerUrl } from './writerHost.ts';

test('accepts only the writing page’s session and correlated leave messages', () => {
  const data = '{"type":"session","signedIn":true}';
  assert.deepEqual(writerMessage(writerUrl, data, writerUrl), { type: 'session', signedIn: true });
  assert.deepEqual(writerMessage(`${writerUrl}?edit=42`, '{"type":"leave","request":3,"pending":false}', writerUrl),
    { type: 'leave', request: 3, pending: false });

  assert.deepEqual(writerMessage('https://rinspace.com', data, writerUrl), { type: 'session', signedIn: true });
  assert.equal(writerMessage('https://rinspace.com', data, 'https://rinspace.com/a/42'), undefined);

  for (const url of [
    'http://rinspace.com/write/markdown',
    'https://rinspace.com.evil.com/write/markdown',
    'https://rinspace.com/a/42',
    'https://user@rinspace.com/write/markdown',
  ]) {
    assert.equal(writerMessage(url, data, writerUrl), undefined);
  }
  assert.deepEqual(
    writerMessage(writerUrl, '{"type":"layout","compact":true,"nextEnabled":true,"pane":"write"}', writerUrl),
    { type: 'layout', compact: true, nextEnabled: true, pane: 'write' },
  );
  assert.equal(writerMessage(writerUrl, '{"type":"layout","compact":true}', writerUrl), undefined);
  assert.equal(writerMessage(writerUrl, '{"type":"session","signedIn":"true"}', writerUrl), undefined);
  assert.equal(writerMessage(writerUrl, '{"type":"leave","request":1.5,"pending":false}', writerUrl), undefined);
  assert.equal(writerMessage(writerUrl, '[', writerUrl), undefined);
});
