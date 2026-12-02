import assert from 'node:assert/strict';
import test from 'node:test';

import { qrLoginCode } from './qrLogin.ts';

test('the scanner accepts only the exact Rinspace login payload', () => {
  const code = 'a'.repeat(43);
  const official = `https://rinspace.com/#app-login=${code}`;
  assert.equal(qrLoginCode(official), code);
  for (const data of [
    official.replace('rinspace.com', 'rinspace.com.example.org'),
    official.replace('rinspace.com', 'rinspace.com@example.org'),
    official.replace('https:', 'http:'),
    official.replace('/#', '/path/#'),
    `${official}&next=https://rinspace.com`,
    `${official}\n`,
    code,
    'https://rinspace.com/a/265',
  ]) assert.equal(qrLoginCode(data), undefined);
});
