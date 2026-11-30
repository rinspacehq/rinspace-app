import type { Account, Status } from './api';

export const token = 'local-device-fixture';
export const outerToken = 'local-outer-device-fixture';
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
const profile = { id: '990009', display_name: 'Outer reader', username: 'outer-reader', bio: 'Reading and writing' };
const journal = { id: '279', type: 'blog', title: 'My Markdown draft', status: 'draft', editor: 'markdown', authorUid: profile.id };
const book = { id: '260', type: 'book', title: 'Published book fixture', status: 'published', authorUid: profile.id };
let retryKey: string | null = null;
const original = globalThis.fetch.bind(globalThis);
const respond = (value: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json' },
}));

globalThis.fetch = (input, options) => {
  const url = new URL(String(input));
  const { pathname, searchParams } = url;
  const headers = new Headers(options?.headers);
  const fixture = headers.get('Authorization') === 'Bearer ' + token;
  const outer = headers.get('Authorization') === 'Bearer ' + outerToken;
  if (url.origin !== 'https://rinspace.com') return fixture || outer ? respond({}, 403) : original(input, options);
  if (pathname === '/api/v1/trends/statuses' || pathname === '/api/v1/timelines/public') return respond([root]);
  if (pathname === '/api/v1/statuses/' + root.id + '/context' && fixture) return respond({ ancestors: [], descendants: [child, sibling] });
  if (pathname === '/api/v1/statuses' && options?.method === 'POST' && fixture) {
    const body = JSON.parse(String(options.body));
    if (body.status !== '@another-reader That sounds good.' || body.in_reply_to_id !== child.id || body.visibility !== 'public') return respond({}, 422);
    const key = headers.get('Idempotency-Key');
    if (!key) return respond({}, 422);
    if (!retryKey) {
      retryKey = key;
      return respond({}, 503);
    }
    return key === retryKey ? respond(submitted) : respond({}, 422);
  }
  for (const item of [root, child, sibling, submitted]) {
    if (pathname === '/api/v1/statuses/' + item.id && fixture) return respond(item);
  }
  if (outer && pathname === '/api/user/info') return respond(profile);
  if (outer && pathname === '/api/content') {
    if (searchParams.get('username') !== profile.username || searchParams.get('include_drafts') !== 'true') return respond({}, 422);
    return respond({ items: searchParams.get('type') === 'blog' ? [journal] : [book] });
  }
  if (fixture || outer) return respond({}, 404);
  return original(input, options);
};
