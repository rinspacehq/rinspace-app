import { DomUtils, parseDocument } from 'htmlparser2';

type HtmlNode = ReturnType<typeof parseDocument>['children'][number];

export type Heading = { key: string; id?: string; title: string; level: number };
export type ReadingPosition = { version: string; offset: number; heading?: string; sectionOffset?: number };

const skippedTags = new Set(['svg', 'math', 'style', 'script', 'iframe', 'object', 'embed', 'form', 'template']);

function escapeHTML(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function articleOutline(html: string): { html: string; headings: Heading[]; hasTextFormulas: boolean } {
  const hasMathMarkup = html.includes('mathjax-chtml');
  if (!hasMathMarkup && !/<h[1-6](?:[\s/>])/i.test(html)) return { html, headings: [], hasTextFormulas: false };
  let hasTextFormulas = false;
  const headings: Heading[] = [];
  const edits: { start: number; end: number; markup: string }[] = [];
  const seen = new Map<string, number>();

  function visit(node: HtmlNode) {
    if (node.type !== 'tag' || skippedTags.has(node.name)) return;
    const formula = node.attribs['data-rin-math-source'];
    if (formula && node.attribs['data-rin-math-engine'] === 'mathjax-chtml' && node.startIndex !== null && node.endIndex !== null) {
      const block = (node.attribs.class ?? '').split(/\s+/).includes('rin-math-display');
      const tag = block ? 'pre' : 'code';
      edits.push({ start: node.startIndex, end: node.endIndex + 1, markup: `<${tag}>${escapeHTML(formula)}</${tag}>` });
      hasTextFormulas = true;
      return;
    }
    const title = /^h[1-6]$/.test(node.name) ? DomUtils.textContent(node).replace(/\s+/g, ' ').trim() : '';
    if (title && node.startIndex !== null) {
      const level = Number(node.name[1]);
      const id = node.attribs.id?.trim() || undefined;
      const identity = JSON.stringify(id ? ['id', id] : [level, title]);
      const occurrence = (seen.get(identity) ?? 0) + 1;
      seen.set(identity, occurrence);
      headings.push({ key: `${identity}:${occurrence}`, id, title, level });
      edits.push({ start: node.startIndex + 3, end: node.startIndex + 3, markup: ` data-rinspace-heading="${headings.length - 1}"` });
    }
    for (const child of node.children) visit(child);
  }

  for (const node of parseDocument(html, { withStartIndices: true, withEndIndices: hasMathMarkup }).children) visit(node);
  let cursor = 0;
  const parts = [];
  for (const { start, end, markup } of edits) {
    parts.push(html.slice(cursor, start), markup);
    cursor = end;
  }
  parts.push(html.slice(cursor));
  return { html: parts.join(''), headings, hasTextFormulas };
}

export function readingVersion(html: string, publicVersion?: string) {
  if (publicVersion) return publicVersion;
  let hash = 2166136261;
  for (let i = 0; i < html.length; i += 1) hash = Math.imul(hash ^ html.charCodeAt(i), 16777619);
  return `body:${html.length}:${hash >>> 0}`;
}

export function parseReadingPosition(raw: string | null): ReadingPosition | undefined {
  if (!raw) return;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('version' in value) || typeof value.version !== 'string'
      || !('offset' in value) || typeof value.offset !== 'number' || !Number.isFinite(value.offset) || value.offset < 0) return;
    const position: ReadingPosition = { version: value.version, offset: value.offset };
    if ('heading' in value && typeof value.heading === 'string' && 'sectionOffset' in value &&
      typeof value.sectionOffset === 'number' && Number.isFinite(value.sectionOffset) && value.sectionOffset >= 0) {
      position.heading = value.heading;
      position.sectionOffset = value.sectionOffset;
    }
    return position;
  } catch {
    return undefined;
  }
}

export function positionAt(version: string, offset: number, anchors: ReadonlyMap<string, number>): ReadingPosition {
  let heading: string | undefined;
  let headingOffset = -1;
  for (const [key, y] of anchors) {
    if (y <= offset && y > headingOffset) {
      heading = key;
      headingOffset = y;
    }
  }
  return heading ? { version, offset, heading, sectionOffset: offset - headingOffset } : { version, offset };
}

export function readingDestination(position: ReadingPosition, version: string, headings: readonly Heading[], anchors: ReadonlyMap<string, number>) {
  const index = position.heading ? headings.findIndex(heading => heading.key === position.heading) : -1;
  if (index < 0) return position.version === version ? position.offset : 0;
  const start = anchors.get(headings[index].key);
  if (start === undefined) return;
  const next = headings[index + 1] && anchors.get(headings[index + 1].key);
  const offset = position.sectionOffset ?? 0;
  return start + (next === undefined ? offset : Math.min(offset, Math.max(0, next - start - 1)));
}
