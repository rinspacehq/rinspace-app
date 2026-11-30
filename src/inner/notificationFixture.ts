import type { Account, Status } from './api';

export const fixtureToken = 'synthetic-inbox-visual-fixture';
const account = (id: string, acct: string, display_name: string): Account => ({
  id, acct, username: acct, display_name, avatar_static: '', url: `https://rinspace.com/@${acct}`,
  following_count: 6, followers_count: 4, statuses_count: 2,
});
export const fixtureAccount = account('8000', 'rinspace-qa', '芥子环测试账户');
const maya = account('8001', 'maya-fixture', 'Marianne de la Vega — a long name');
const rin = account('8002', 'rin-fixture', '测试用户 琳');
const sam = account('8003', 'sam-fixture', 'Sam');
const alex = account('8004', 'alex-fixture', 'Alex Chen');
const robin = account('8005', 'robin-fixture', 'Robin');
const accounts = [fixtureAccount, maya, rin, sam, alex, robin];

const post = (id: string, author: Account, content: string, warning = '', reply = false): Status => ({
  id, account: author, content, created_at: '2026-11-30T01:00:00Z', url: null, sensitive: false,
  spoiler_text: warning, media_attachments: [], replies_count: 0, reblogs_count: 0, favourites_count: 1,
  visibility: 'public', reblog: null, in_reply_to_account_id: reply ? fixtureAccount.id : null,
});
const posts = [
  post('9001', fixtureAccount, '<p>Long-form fixture to test preview wrapping on a small screen. 正文预览应该保留可读的行距和足够的留白。</p>'),
  post('9002', rin, '<p>回复样例。See you at the next reading group.</p>', '', true),
  post('9003', maya, '<p>Protected by a content warning.</p>', '内容提示：此处只显示作者填写的提示'),
];
const group = (id: string, type: string, ids: string[], status?: string, count = ids.length) => ({
  group_key: `${type}-${id}`, type, page_max_id: id, most_recent_notification_id: id,
  notifications_count: count, sample_account_ids: ids, status_id: status,
  latest_page_notification_at: '2026-11-30T01:00:00Z',
});
const groups = [
  group('120000000000000008', 'favourite', [maya.id, rin.id, sam.id], '9001', 4),
  group('120000000000000007', 'mention', [rin.id], '9002'),
  group('120000000000000006', 'reblog', [alex.id, sam.id], '9001'),
  group('120000000000000005', 'follow', [robin.id]),
  group('120000000000000004', 'quote', [maya.id], '9003'),
  group('120000000000000003', 'poll', [fixtureAccount.id], '9001'),
];
let lastRead = '120000000000000004';
const originalFetch = globalThis.fetch;
const respond = (value: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } }));

globalThis.fetch = (input, options) => {
  if (new Headers(options?.headers).get('Authorization') !== `Bearer ${fixtureToken}`) return originalFetch(input, options);
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.origin !== 'https://rinspace.com') return respond({}, 404);
  const { pathname, searchParams } = url;
  if (pathname === '/api/v2/notifications/unread_count') return respond({ count: lastRead === groups[0].page_max_id ? 0 : 100 });
  if (pathname === '/api/v1/markers') {
    if (options?.method === 'POST') lastRead = JSON.parse(String(options.body)).notifications.last_read_id;
    return respond({ notifications: { last_read_id: lastRead } });
  }
  if (pathname === '/api/v2/notifications') {
    const visible = searchParams.getAll('types[]').includes('mention') ? groups.filter(item => item.type === 'mention') : groups;
    return respond({ accounts, statuses: posts, notification_groups: visible });
  }
  if (pathname === '/api/v1/trends/statuses' || pathname === '/api/v1/timelines/public' || pathname === '/api/v1/timelines/home') {
    return respond(searchParams.get('offset') && searchParams.get('offset') !== '0' ? [] : posts);
  }
  if (pathname === '/api/v1/accounts/lookup') return respond(accounts.find(person => person.acct === searchParams.get('acct')) ?? fixtureAccount);
  if (pathname.startsWith('/api/v1/accounts/')) return respond([]);
  const id = pathname.match(/^\/api\/v1\/statuses\/(\d+)(?:\/(context))?$/);
  if (id?.[2]) return respond({ ancestors: [], descendants: [] });
  if (id) return respond(posts.find(item => item.id === id[1]) ?? {}, posts.some(item => item.id === id[1]) ? 200 : 404);
  // Never transmit the fixture token to a live service.
  return respond({}, 404);
};
