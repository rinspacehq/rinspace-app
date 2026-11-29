import { DomUtils, parseDocument } from 'htmlparser2';

export type Equation = { svg: string; width: number; height: number };

const vectorTags = new Set(['svg', 'g', 'path', 'rect', 'text', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);

export function readPublishedMath(svg: string | undefined): Equation | undefined {
  if (!svg || svg.length > 48 * 1024 || !/^<svg\s[^>]+>/.test(svg) || !svg.endsWith('</svg>')) return;
  const { children } = parseDocument(svg, { xmlMode: true });
  const root = children[0];
  if (children.length !== 1 || root?.type !== 'tag' || root.name !== 'svg') return;
  const width = Number.parseFloat(root.attribs.width ?? '');
  const height = Number.parseFloat(root.attribs.height ?? '');
  const box = root.attribs.viewBox?.trim().split(/\s+/).map(Number);
  if (!root.attribs.width?.endsWith('ex') || !root.attribs.height?.endsWith('ex') ||
      !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 ||
      box?.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) return;
  const elements = [root, ...DomUtils.findAll(() => true, root.children)];
  if (elements.some(node => !vectorTags.has(node.name) || Object.entries(node.attribs).some(([name, value]) =>
    /^(?:on|style$|(?:xlink:)?href$)/i.test(name) || /url\s*\(/i.test(value)))) return;
  return { svg, width, height };
}
