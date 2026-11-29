import assert from 'node:assert/strict';
import test from 'node:test';

import { writerMessage, writerUrl } from './writerHost.ts';

test('accepts only the writing page’s session and correlated leave messages', () => {
  const data = '{"type":"session","signedIn":true}';
  assert.deepEqual(writerMessage(writerUrl, data), { type: 'session', signedIn: true });
  assert.deepEqual(writerMessage(`${writerUrl}?edit=42`, '{"type":"leave","request":3,"pending":false}'),
    { type: 'leave', request: 3, pending: false });

  for (const url of [
    'http://rinspace.com/write/markdown',
    'https://rinspace.com.evil.com/write/markdown',
    'https://rinspace.com/a/42',
    'https://user@rinspace.com/write/markdown',
  ]) {
    assert.equal(writerMessage(url, data), undefined);
  }
  assert.equal(writerMessage(writerUrl, '{"type":"session","signedIn":"true"}'), undefined);
  assert.equal(writerMessage(writerUrl, '{"type":"leave","request":1.5,"pending":false}'), undefined);
  assert.equal(writerMessage(writerUrl, '['), undefined);
});
