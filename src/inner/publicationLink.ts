import { DomUtils, parseDocument } from 'htmlparser2';

import { nativeTarget } from '../nativeLinks.ts';

export type PublicationKind = 'article' | 'book';
export type PublicationSummary = { title: string; author?: string; description?: string };

export function publicationLink(content: string, previewUrl?: string) {
  const candidates = DomUtils.getElementsByTagName('a', parseDocument(content).children).map(anchor => anchor.attribs.href);
  if (previewUrl) candidates.push(previewUrl);
  for (const href of candidates) {
    const target = nativeTarget(href);
    if (target?.screen !== 'Article' && target?.screen !== 'BookReader') continue;
    const path = new URL(href).pathname;
    if (path.startsWith('/a/') || path.startsWith('/books/')) {
      return { href, id: target.id, kind: path.startsWith('/books/') ? 'book' as const : 'article' as const };
    }
  }
  return undefined;
}

export function publicationSummary(head: string, id: string, kind: PublicationKind): PublicationSummary | undefined {
  const markup = parseDocument(head).children;
  const expected = kind === 'book' ? 'Book' : 'BlogPosting';
  for (const script of DomUtils.getElementsByTagName('script', markup)) {
    if (script.attribs.type !== 'application/ld+json' || script.attribs['data-rin-metadata'] !== 'json-ld') continue;
    try {
      const root = JSON.parse(DomUtils.textContent(script));
      const entries = Array.isArray(root?.['@graph']) ? root['@graph'] : [root];
      for (const entry of entries) {
        if (entry?.['@type'] !== expected || typeof entry.url !== 'string') continue;
        const target = publicationLink('', entry.url);
        if (target?.id !== id || target.kind !== kind) continue;
        const title = text(entry.name) || text(entry.headline);
        if (!title) continue;
        const people = Array.isArray(entry.author) ? entry.author : [entry.author];
        return {
          title,
          description: text(entry.description),
          author: [...new Set(people.map((person: { name?: unknown } | undefined) => text(person?.name)).filter(Boolean))].join('、') || undefined,
        };
      }
    } catch {
      // A malformed metadata script cannot populate a card.
    }
  }
}

function text(value: unknown) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 400) : undefined;
}
