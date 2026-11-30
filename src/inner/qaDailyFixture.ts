import type { Account, Status } from './api';

export const account: Account = { id: '990001', acct: 'device-check', username: 'device-check', display_name: 'Device check',
  avatar_static: '', url: 'https://rinspace.com/@device-check', source: { privacy: 'public' } };
export const token = 'local-device-fixture';
const another = { ...account, id: '990002', acct: 'another-reader', username: 'another-reader', display_name: 'Another reader' };
const id = '118888888888888801';
const published = '118888888888888889';

function post(statusId: string, content: string, author = account): Status {
  return {
    id: statusId, account: author, content, url: `https://rinspace.com/p/${statusId}`, created_at: '2026-11-30T07:30:00Z',
    sensitive: false, spoiler_text: '', media_attachments: [], replies_count: 0, reblogs_count: 0,
    favourites_count: 0, visibility: 'public', reblog: null,
  };
}

const trending = [post(id, '<p>Reading recommendations <a href="https://rinspace.com/a/279">a paper</a></p>'),
  post('118888888888888802', '<p>A textbook <a href="https://rinspace.com/books/260">a book</a></p>', another)];
const following = Array.from({ length: 20 }, (_, i) => post(String(118888888888888850n - BigInt(i)),
  `<p>Following example ${i + 1}. ${'This is a sample paragraph for keeping a reading position. '.repeat(5)}</p>`, another));
let content = '';
let edited = false;

const original = globalThis.fetch.bind(globalThis);
const reply = (value: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json' },
}));

globalThis.fetch = (input, options) => {
  const url = new URL(String(input));
  if (url.origin !== 'https://rinspace.com') return original(input, options);
  const fixture = new Headers(options?.headers).get('Authorization') === `Bearer ${token}`;
  const { pathname, searchParams } = url;
  if (pathname === '/api/v1/trends/statuses') return reply(trending);
  if (pathname === '/api/v1/timelines/home' && fixture) {
    const before = searchParams.get('max_id');
    return reply(before ? following.filter(item => BigInt(item.id) < BigInt(before)) : following);
  }
  if (pathname === '/api/v1/statuses' && options?.method === 'POST' && fixture) {
    content = JSON.parse(String(options.body)).status;
    return reply(post(published, `<p>${content}</p>`));
  }
  if (pathname === `/api/v1/statuses/${published}/source` && fixture) return reply({ text: content, spoiler_text: '' });
  if (pathname === `/api/v1/statuses/${published}` && options?.method === 'PUT' && fixture) {
    content = JSON.parse(String(options.body)).status;
    edited = true;
    return reply({ ...post(published, `<p>${content}</p>`), edited_at: '2026-11-30T07:36:00Z' });
  }
  if (pathname === '/api/v1/reports' && options?.method === 'POST' && fixture) return reply({ id: '98001' });
  if (pathname === `/api/v1/accounts/${another.id}/mute` && options?.method === 'POST' && fixture) return reply({ muted: true });
  if (pathname.endsWith('/context') && fixture) return reply({ ancestors: [], descendants: [] });
  if (pathname.startsWith('/api/v1/statuses/') && fixture) {
    const statusId = pathname.split('/').pop();
    if (statusId === published) return reply({ ...post(published, `<p>${content}</p>`), edited_at: edited ? '2026-11-30T07:36:00Z' : undefined });
    const status = [...trending, ...following].find(candidate => candidate.id === statusId);
    return status ? reply(status) : reply({}, 404);
  }
  if (fixture) return reply({}, 404);
  return original(input, options);
};
