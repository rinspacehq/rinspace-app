import type { Status } from './api.ts';

export interface ConversationContext {
  ancestors: Status[];
  descendants: Status[];
}

export function conversationRows(current: Status | undefined, context: ConversationContext, posted: readonly Status[] = [], showEarlier = false) {
  if (!current) return [];
  const ancestors = context.ancestors.filter(item => item.id !== current.id);
  const earlier = showEarlier ? ancestors : ancestors.slice(-1);
  const items = new Map([...context.descendants, ...ancestors, current].map(item => [item.id, item]));
  const visited = new Set(ancestors.map(item => item.id));
  visited.add(current.id);
  const descendants = context.descendants.filter(item => {
    if (visited.has(item.id)) return false;
    visited.add(item.id);
    return true;
  });
  const pending = new Map<string, Status[]>();
  for (const post of posted) {
    if (!post.in_reply_to_id || items.has(post.id)) continue;
    const siblings = pending.get(post.in_reply_to_id) ?? [];
    siblings.push(post);
    pending.set(post.in_reply_to_id, siblings);
    items.set(post.id, post);
  }
  const visible: Status[] = [];
  function append(post: Status) {
    visible.push(post);
    const replies = pending.get(post.id);
    pending.delete(post.id);
    replies?.forEach(append);
  }
  earlier.forEach(append);
  const currentIndex = visible.length;
  append(current);
  descendants.forEach(append);
  const depth = new Map<string, number>();
  return visible.map((item, index) => {
    const post = items.get(item.id) ?? item;
    const parent = post.in_reply_to_id ? items.get(post.in_reply_to_id) : undefined;
    const nested = parent && depth.has(parent.id) ? Math.min(2, (depth.get(parent.id) ?? 0) + 1) : 0;
    if (index >= currentIndex) depth.set(post.id, nested);
    return { post, parent, indent: Math.max(0, nested - 1) };
  });
}
