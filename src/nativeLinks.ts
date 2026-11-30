import { siteOrigin } from './navigation.ts';

export type NativeTarget =
  | { screen: 'Article'; id: string }
  | { screen: 'BookReader'; id: string; chapter?: string }
  | { screen: 'TagDetail'; id: string }
  | { screen: 'Thread'; id: string }
  | { screen: 'Profile'; acct: string }
  | { screen: 'InnerTopic'; name: string }
  | { screen: 'Home'; world: 'outer' | 'inner' };

export function nativeTarget(raw: string): NativeTarget | undefined {
  try {
    const url = new URL(raw);
    if (url.origin !== siteOrigin || url.username || url.password || url.protocol !== 'https:') return;
    const { pathname } = url;
    const post = /^\/p\/([1-9]\d{0,19})(?:\/[^/]+)?\/?$/.exec(pathname)
      ?? /^\/@[a-z0-9_.-]+\/([1-9]\d{0,19})\/?$/i.exec(pathname);
    if (post) return { screen: 'Thread', id: post[1] };
    const book = /^\/books\/([1-9]\d{0,19})\/read(?:\/[^/]+)?\/?$/.exec(pathname);
    if (book) {
      const chapter = url.hash ? decodeURIComponent(url.hash.slice(1)) : undefined;
      return chapter && chapter.length <= 200 ? { screen: 'BookReader', id: book[1], chapter } : { screen: 'BookReader', id: book[1] };
    }
    const article = /^\/(?:a|books|announcements|questions|discussions)\/([1-9]\d{0,19})(?:\/[^/]+)?\/?$/.exec(pathname);
    if (article) return { screen: 'Article', id: article[1] };
    if (url.searchParams.get('world') === 'inner') {
      const profile = /^\/@([^/]+)\/?$/.exec(pathname);
      if (profile) {
        const acct = decodeURIComponent(profile[1]);
        if (/^[a-z0-9_.-]{1,80}(?:@[a-z0-9.-]{1,253})?$/i.test(acct)) return { screen: 'Profile', acct };
      }
      const topic = /^\/tags\/([^/]+)\/?$/.exec(pathname);
      if (topic) {
        const name = decodeURIComponent(topic[1]);
        if (/^[\p{L}\p{M}\p{N}_]{1,128}$/u.test(name)) return { screen: 'InnerTopic', name };
      }
    } else {
      const tag = /^\/tags\/(?:([1-9]\d{0,19})(?:\/(?:info(?:\/[^/]+)?|[^/]+))?|([^/]+)(?:\/info)?)\/?$/.exec(pathname);
      if (tag) {
        const id = decodeURIComponent(tag[1] || tag[2]);
        if (id !== 'new' && /^[\p{L}\p{M}\p{N}_.-]{1,128}$/u.test(id) && !pathname.endsWith('/edit')) return { screen: 'TagDetail', id };
      }
    }
    if (pathname === '/' || pathname === '/home') return { screen: 'Home', world: url.searchParams.get('world') === 'inner' ? 'inner' : 'outer' };
    if (pathname === '/explore' && url.searchParams.get('world') === 'inner') return { screen: 'Home', world: 'inner' };
  } catch {
    // App can leave unrecognized links with the system.
  }
}

export function replyNotificationLink(raw: unknown) {
  return typeof raw === 'string' && nativeTarget(raw)?.screen === 'Thread' ? raw : undefined;
}
