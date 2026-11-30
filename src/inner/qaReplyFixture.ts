import type { Account, Status } from './api';

export const token = 'local-device-fixture';
export const account: Account = { id: '990001', acct: 'device-check', username: 'device-check', display_name: 'Device check',
  avatar_static: '', url: 'https://rinspace.com/@device-check', source: { privacy: 'public' } };
const parentAuthor = { ...account, id: '990002', acct: 'thread-author', display_name: 'Thread author' };
const childAuthor = { ...account, id: '990003', acct: 'another-reader', display_name: 'Another reader' };

function post(id: string, content: string, author: Account, parent?: string): Status {
  return {
    id, account: author, content: '<p>' + content + '</p>', url: 'https://rinspace.com/p/' + id, created_at: '2026-11-30T07:30:00Z',
    in_reply_to_id: parent, sensitive: false, spoiler_text: '', media_attachments: [], replies_count: 0,
    reblogs_count: 0, favourites_count: 0, visibility: 'public', reblog: null,
  };
}

const root = post('118888888888888801', 'What should we read next?', parentAuthor);
const child = post('118888888888888802', 'Try a short article first.', childAuthor, root.id);
const sibling = post('118888888888888803', 'Another suggestion.', parentAuthor, root.id);
const submitted = post('118888888888888804', 'That sounds good.', account, child.id);
const secondReply = post('118888888888888805', 'One more reply.', account, root.id);
let retryKey: string | null = null;
const original = globalThis.fetch.bind(globalThis);
const respond = (value: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json' },
}));

globalThis.fetch = (input, options) => {
  const url = new URL(String(input));
  const { pathname } = url;
  const headers = new Headers(options?.headers);
  const fixture = headers.get('Authorization') === 'Bearer ' + token;
  if (url.origin !== 'https://rinspace.com') return fixture ? respond({}, 403) : original(input, options);
  if (pathname === '/api/v1/trends/statuses' || pathname === '/api/v1/timelines/public') return respond([root]);
  if (pathname === '/api/v1/statuses/' + root.id + '/context' && fixture) return respond({ ancestors: [], descendants: [child, sibling] });
  if (pathname === '/api/v1/statuses' && options?.method === 'POST' && fixture) {
    const body = JSON.parse(String(options.body));
    if (body.visibility !== 'public' || !headers.get('Idempotency-Key')) return respond({}, 422);
    if (body.status === '@another-reader That sounds good.' && body.in_reply_to_id === child.id) {
      const key = headers.get('Idempotency-Key');
      if (!retryKey) {
        retryKey = key;
        return respond({}, 503);
      }
      return key === retryKey ? respond(submitted) : respond({}, 422);
    }
    if (body.status === '@thread-author One more reply.' && body.in_reply_to_id === root.id) return respond(secondReply);
    return respond({}, 422);
  }
  for (const item of [root, child, sibling, submitted, secondReply]) {
    if (pathname === '/api/v1/statuses/' + item.id && fixture) return respond(item);
    if (pathname === '/api/v1/statuses/' + item.id + '/context' && fixture) return respond({ ancestors: [root], descendants: [] });
  }
  if (fixture) return respond({}, 404);
  return original(input, options);
};
