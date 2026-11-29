export type RootTab = 'home' | 'search' | 'notifications';
export type World = 'inner' | 'outer';
export type OuterSection = 'community' | 'tags' | 'books';

export function isHome(world: World, tab: RootTab, section: OuterSection) {
  return tab === 'home' && (world === 'inner' || section === 'community');
}

export function usesRail(width: number) {
  return width >= 768;
}

type Swipe = { x0: number; dx: number; dy: number; vx: number };

export function drawerSwipe(swipe: Swipe, width: number, phase: 'start' | 'finish') {
  // Leave both Android system back edges alone. The navigator handles its own detail gestures.
  if (swipe.x0 < 28 || swipe.x0 > width - 28 || swipe.dx < 22 || swipe.dx <= Math.abs(swipe.dy) * 1.6) return false;
  return phase === 'start' || swipe.dx >= 72 || (swipe.dx >= 36 && swipe.vx >= 0.5);
}

export function drawerDismissal(dx: number, dy: number, vx: number, side: 'left' | 'right', width: number, phase: 'start' | 'finish') {
  const direction = side === 'left' ? -1 : 1;
  const distance = dx * direction;
  if (distance < 12 || distance <= Math.abs(dy) * 1.4) return false;
  return phase === 'start' || distance >= width * 0.28 || (distance >= 30 && vx * direction >= 0.45);
}
