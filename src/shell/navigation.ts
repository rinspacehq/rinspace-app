export type RootTab = 'home' | 'search' | 'notifications';
export type World = 'inner' | 'outer';

export function usesRail(width: number) {
  return width >= 768;
}

type Swipe = { x0: number; dx: number; dy: number; vx: number };

export function drawerSwipe(swipe: Swipe, width: number, phase: 'start' | 'finish') {
  // Leave both Android system back edges alone. The navigator handles its own detail gestures.
  if (swipe.x0 < 28 || swipe.x0 > width - 28 || swipe.dx < 22 || swipe.dx <= Math.abs(swipe.dy) * 1.6) return false;
  return phase === 'start' || swipe.dx >= 72 || (swipe.dx >= 36 && swipe.vx >= 0.5);
}
