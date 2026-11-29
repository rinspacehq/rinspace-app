import type { Status } from './api.ts';

export type Reaction = 'favourite' | 'reblog' | 'bookmark';
export type Reactions = Pick<Status, 'favourited' | 'reblogged' | 'bookmarked' | 'favourites_count' | 'reblogs_count'>;

export function nextReaction(previous: Reactions, action: Reaction) {
  switch (action) {
    case 'favourite': {
      const enabled = Boolean(previous.favourited);
      return { enabled, value: {
        ...previous, favourited: !enabled, favourites_count: Math.max(0, previous.favourites_count + (enabled ? -1 : 1)),
      } };
    }
    case 'reblog': {
      const enabled = Boolean(previous.reblogged);
      return { enabled, value: {
        ...previous, reblogged: !enabled, reblogs_count: Math.max(0, previous.reblogs_count + (enabled ? -1 : 1)),
      } };
    }
    case 'bookmark': {
      const enabled = Boolean(previous.bookmarked);
      return { enabled, value: { ...previous, bookmarked: !enabled } };
    }
  }
}
