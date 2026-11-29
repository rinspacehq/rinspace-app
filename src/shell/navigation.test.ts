import assert from 'node:assert/strict';
import { test } from 'node:test';

import { drawerDismissal, drawerSwipe, isHome, usesRail } from './navigation.ts';

test('chooses a bottom bar or navigation rail using available logical width', () => {
  for (const width of [320, 393, 600, 767]) assert.equal(usesRail(width), false);
  for (const width of [768, 834, 1080]) assert.equal(usesRail(width), true);
});

test('only the visible home timeline or community stream switches worlds', () => {
  assert.equal(isHome('inner', 'home', 'community'), true);
  assert.equal(isHome('outer', 'home', 'community'), true);
  assert.equal(isHome('outer', 'home', 'books'), false);
  assert.equal(isHome('outer', 'home', 'tags'), false);
  assert.equal(isHome('outer', 'search', 'community'), false);
  assert.equal(isHome('inner', 'notifications', 'community'), false);
});

test('a drawer follows its closing direction without claiming vertical scrolling', () => {
  assert.equal(drawerDismissal(-22, 7, 0, 'left', 312, 'start'), true);
  assert.equal(drawerDismissal(-115, 35, -0.1, 'left', 312, 'finish'), true);
  assert.equal(drawerDismissal(-34, 5, -0.55, 'left', 312, 'finish'), true);
  assert.equal(drawerDismissal(-35, 54, -0.55, 'left', 312, 'start'), false);
  assert.equal(drawerDismissal(115, 8, 0.55, 'left', 312, 'start'), false);
  assert.equal(drawerDismissal(-35, 5, -0.1, 'left', 312, 'finish'), false);
  assert.equal(drawerDismissal(116, 5, 0, 'right', 312, 'finish'), true);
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
