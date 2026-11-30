import type { Account, Status } from './api.ts';

export interface ReplyTarget {
  id: string;
  account: Pick<Account, 'id' | 'acct' | 'display_name' | 'avatar_static'>;
  preview: string;
  visibility: Status['visibility'];
}

export function restoreReplyBody(text: string, recipient?: string) {
  const prefix = recipient ? recipient + ' ' : '';
  return prefix && text.startsWith(prefix) ? text.slice(prefix.length) : text;
}

export function replyPostText(body: string, recipient?: string) {
  const text = body.trim();
  if (!recipient || text.split(/\s/, 1)[0].toLowerCase() === recipient.toLowerCase()) return text;
  return text ? `${recipient} ${text}` : recipient;
}
