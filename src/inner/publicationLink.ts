import { DomUtils, parseDocument } from 'htmlparser2';

import { nativeTarget } from '../nativeLinks.ts';

export type PublicationKind = 'article' | 'book';
export type PublicationSummary = { title: string; author?: string; excerpt: string };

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

export function publicationSummary(prefix: string, id: string, kind: PublicationKind): PublicationSummary | undefined {
  // The publication API emits its feed fields before the rendered body. Read until the native excerpt is complete.
  for (const match of prefix.matchAll(/"excerpt"\s*:\s*"(?:[^"\\]|\\.)*"(?=\s*[,}])/gs)) {
    try {
      const item = JSON.parse(prefix.slice(0, match.index + match[0].length) + '}');
      if (item.id !== id || item.status !== 'published' || item.sourceVisibility === 'private' ||
        (kind === 'book' ? item.type !== 'book' : !['blog', 'article'].includes(item.type)) ||
        typeof item.title !== 'string' || !item.title.trim() || typeof item.excerpt !== 'string') return;
      return { title: item.title, author: typeof item.author === 'string' ? item.author : undefined, excerpt: item.excerpt };
    } catch {
      // A nested excerpt is not the publication's own field.
    }
  }
}
