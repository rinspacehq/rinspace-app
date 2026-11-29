import assert from 'node:assert/strict';
import { test } from 'node:test';

import { drawerSwipe, usesRail } from './navigation.ts';

test('chooses a bottom bar or navigation rail using available logical width', () => {
  for (const width of [320, 393, 600, 767]) assert.equal(usesRail(width), false);
  for (const width of [768, 834, 1080]) assert.equal(usesRail(width), true);
});

test('swipe opens the left drawer with deliberate horizontal movement', () => {
  const right = { x0: 55, dx: 85, dy: 12, vx: 0.35 };
  assert.equal(drawerSwipe(right, 393, 'start'), true);
  assert.equal(drawerSwipe(right, 393, 'finish'), true);
  assert.equal(drawerSwipe({ ...right, dx: 36, vx: 0.6 }, 393, 'finish'), true);
  for (const swipe of [
    { ...right, x0: 1 }, { ...right, x0: 383 }, { ...right, dy: 78 },
    { ...right, dx: -85 }, { ...right, dx: 18 },
  ]) assert.equal(drawerSwipe(swipe, 393, 'start'), false);
  assert.equal(drawerSwipe({ ...right, dx: 36 }, 393, 'finish'), false);
});
