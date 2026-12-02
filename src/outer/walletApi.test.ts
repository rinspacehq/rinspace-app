import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupQuantity, parseStatement, parseSummary, sponsorFen, yuanFromFen } from './walletApi.ts';

test('keeps large wallet balances and statement quantities precise', () => {
  const available = '9223372036854775807';
  const balance = { available, reserved: '0', restricted: '0' };
  assert.equal(parseSummary({ ordinary: balance, bound: balance }).ordinary.available, available);
  assert.equal(groupQuantity(available), '9,223,372,036,854,775,807');
  assert.equal(yuanFromFen(available), '¥92,233,720,368,547,758.07');
  assert.throws(() => parseSummary({ ordinary: { ...balance, available: Number(available) }, bound: balance }));
  const row = { operation: { operation_id: 'ec190c26-23e6-4691-8420-420f81169760', state: 'COMPLETED',
    created_at: '2026-12-01T10:00:00Z' }, perspective: 'received', unit: 'SG_BOUND', quantity: available };
  assert.equal(parseStatement(row).quantity, available);
  assert.throws(() => parseStatement({ ...row, quantity: -1 }));
});

test('uses the existing whole-yuan sponsorship limit', () => {
  assert.equal(sponsorFen('1'), 100);
  assert.equal(sponsorFen('10000'), 1_000_000);
  for (const value of ['', '0', '1.25', '01', '1e3', '10001', '100,000', '-1']) {
    assert.equal(sponsorFen(value), undefined);
  }
});
