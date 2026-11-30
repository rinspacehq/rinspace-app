import type { Poll, PollLimits } from './api.ts';

export const defaultPollLimits: PollLimits = {
  max_options: 4, max_characters_per_option: 50, min_expiration: 300, max_expiration: 2_629_746,
};

export interface PollDraft {
  options: string[];
  multiple: boolean;
  expires_in: number;
}

export function preparePoll(draft: PollDraft, limits: PollLimits) {
  const options = draft.options.map(option => option.trim());
  if (options.length < 2 || options.length > limits.max_options || new Set(options).size !== options.length ||
    options.some(option => !option || Array.from(option).length > limits.max_characters_per_option) ||
    !Number.isSafeInteger(draft.expires_in) || draft.expires_in < limits.min_expiration || draft.expires_in > limits.max_expiration) return;
  return { ...draft, options };
}

export function pollEnded(poll: Poll, now = Date.now()) {
  return poll.expired || (poll.expires_at !== null && Date.parse(poll.expires_at) <= now);
}

export function pollShare(poll: Poll, option: Poll['options'][number]) {
  if (option.votes_count === null || option.votes_count === undefined) return;
  const total = poll.multiple ? poll.voters_count ?? poll.votes_count : poll.votes_count;
  return total > 0 ? Math.min(100, Math.round(100 * option.votes_count / total)) : 0;
}
