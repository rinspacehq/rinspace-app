import { toByteArray } from 'base64-js';
import { DomUtils, parseDocument } from 'htmlparser2';
import { mathMarkup } from './mathMarkup.ts';

type HtmlNode = ReturnType<typeof parseDocument>['children'][number];

export type Heading = { key: string; id?: string; title: string; level: number };
export type ReadingPosition = { version: string; offset: number; heading?: string; sectionOffset?: number };

const skippedTags = new Set(['svg', 'math', 'style', 'script', 'iframe', 'object', 'embed', 'form', 'template']);

type MarkdownRender = {
  schemaVersion?: string;
  entrypoint?: string;
  sourceSha256?: string;
  result?: {
    schemaVersion?: string;
    contentKind?: string;
    engine?: string;
    projectHash?: string;
    resultHash?: string;
    inline?: {
      schemaVersion?: string;
      state?: string;
      contentKind?: string;
      documentEngine?: string;
      projectHash?: string;
      bundleHash?: string;
      pages?: { sourcePath?: string; fragmentFormat?: string; fragment?: string; dependencyHashes?: string[] }[];
    };
  };
};

export function storedMarkdownHtml(encoded: string) {
  if (encoded.length > 24 * 1024 * 1024 || encoded.length % 4 === 1 || !/^[A-Za-z0-9_-]+$/.test(encoded)) return '';
  try {
    const bytes = toByteArray(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '='));
    let decoded: string;
    if (typeof TextDecoder !== 'undefined') {
      decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } else {
      let escaped = '';
      for (const byte of bytes) {
        escaped += byte > 127 || byte === 37 ? `%${byte.toString(16)}` : String.fromCharCode(byte);
      }
      decoded = decodeURIComponent(escaped);
    }
    const stored: MarkdownRender = JSON.parse(decoded);
    const result = stored?.result;
    const bundle = result?.inline;
    const page = bundle?.pages?.[0];
    const hash = /^[a-f0-9]{64}$/;
    if (stored?.schemaVersion !== 'rin-markdown-article-render/v1' || !hash.test(stored.sourceSha256 ?? '') ||
        result?.schemaVersion !== 'rin-render-result/v1' || result.contentKind !== 'markdown' || result.engine !== 'rin-markdown' ||
        !hash.test(result.projectHash ?? '') || !hash.test(result.resultHash ?? '') ||
        bundle?.state !== 'final' || bundle.contentKind !== 'markdown' || bundle.documentEngine !== 'rin-markdown' ||
        !['rin-document-bundle/v1', 'rin-document-bundle/v2'].includes(bundle.schemaVersion ?? '') ||
        bundle.projectHash !== result.projectHash || bundle.bundleHash !== result.resultHash ||
        !Array.isArray(bundle.pages) || bundle.pages.length !== 1 || page?.fragmentFormat !== 'html' ||
        (stored.entrypoint === undefined ? !page.dependencyHashes?.includes(stored.sourceSha256 ?? '') :
          typeof stored.entrypoint !== 'string' || page.sourcePath !== stored.entrypoint)) return '';
    return typeof page.fragment === 'string' ? page.fragment : '';
  } catch {
    return '';
  }
}

export function articleOutline(html: string): { html: string; headings: Heading[] } {
  const hasMathMarkup = /mathjax-chtml|<math(?:[\s/>])/i.test(html);
  if (!hasMathMarkup && !/<h[1-6](?:[\s/>])/i.test(html)) return { html, headings: [] };
  const headings: Heading[] = [];
  const edits: { start: number; end: number; markup: string }[] = [];
  const seen = new Map<string, number>();

  function visit(node: HtmlNode) {
    if (node.type === 'style' && node.attribs['data-rin-math-engine'] === 'mathjax-chtml' &&
        node.startIndex !== null && node.endIndex !== null) {
      edits.push({ start: node.startIndex, end: node.endIndex + 1, markup: '' });
      return;
    }
    if (node.type !== 'tag') return;
    if (node.name === 'math' && node.startIndex !== null && node.endIndex !== null) {
      const source = html.slice(node.startIndex, node.endIndex + 1);
      const label = node.attribs.alttext || DomUtils.textContent(node).trim();
      edits.push({ start: node.startIndex, end: node.endIndex + 1,
        markup: mathMarkup(source, node.attribs.display === 'block', 'MathML', label) });
      return;
    }
    if (skippedTags.has(node.name)) return;
    const formula = node.attribs['data-rin-math-source'];
    if (formula && node.attribs['data-rin-math-engine'] === 'mathjax-chtml' && node.startIndex !== null && node.endIndex !== null) {
      const block = (node.attribs.class ?? '').split(/\s+/).includes('rin-math-display');
      const container = node.children.find(child => child.type === 'tag' && child.name === 'mjx-container');
      const vector = container?.type === 'tag' ? container.attribs['data-rin-math-native-svg'] : undefined;
      edits.push({ start: node.startIndex, end: node.endIndex + 1, markup: mathMarkup(formula, block, 'TeX', formula, vector) });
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
  return { html: parts.join(''), headings };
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
