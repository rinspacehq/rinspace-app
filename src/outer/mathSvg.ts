import { loadSvgFont } from './mathSvgFonts.ts';
import type { MathFormat } from './mathMarkup.ts';
import type { Equation } from './publishedMath.ts';

async function createEngine() {
  const [{ mathjax }, { TeX }, { MathML }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }, { MathJaxNewcmFont }] = await Promise.all([
    import('@mathjax/src/mjs/mathjax.js'),
    import('@mathjax/src/mjs/input/tex.js'),
    import('@mathjax/src/mjs/input/mathml.js'),
    import('@mathjax/src/mjs/output/svg.js'),
    import('@mathjax/src/mjs/adaptors/liteAdaptor.js'),
    import('@mathjax/src/mjs/handlers/html.js'),
    import('@mathjax/mathjax-newcm-font/mjs/svg.js'),
    import('@mathjax/src/mjs/input/tex/base/BaseConfiguration.js'),
    import('@mathjax/src/mjs/input/tex/ams/AmsConfiguration.js'),
    import('@mathjax/src/mjs/input/tex/color/ColorConfiguration.js'),
    import('@mathjax/src/mjs/input/tex/extpfeil/ExtpfeilConfiguration.js'),
    import('@mathjax/src/mjs/input/tex/newcommand/NewcommandConfiguration.js'),
    import('@mathjax/src/mjs/input/tex/configmacros/ConfigMacrosConfiguration.js'),
  ]);
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  mathjax.asyncLoad = loadSvgFont;
  const document = mathjax.document('', {
    InputJax: [new TeX({
      packages: ['base', 'ams', 'color', 'extpfeil', 'newcommand', 'configmacros'],
      maxMacros: 1600, maxBuffer: 6500,
    }), new MathML()],
    // Browser line breaking emits several SVG siblings for one inline equation.
    OutputJax: new SVG({ fontCache: 'none', fontData: MathJaxNewcmFont, linebreaks: { inline: false } }),
  });
  return { document, adaptor };
}

let engine: ReturnType<typeof createEngine> | undefined;
let pending: Promise<void> = Promise.resolve();
let lastYield = 0;
const cache = new Map<string, { promise: Promise<Equation | undefined>; result?: Equation }>();

export function cachedMath(source: string, display: boolean, format: MathFormat) {
  return cache.get(JSON.stringify([source, display, format]))?.result;
}

export function typesetMath(source: string, display: boolean, format: MathFormat = 'TeX') {
  if (!source.trim() || source.length > 6000) return Promise.resolve(undefined);
  const key = JSON.stringify([source, display, format]);
  const cached = cache.get(key);
  if (cached) return cached.promise;
  const conversion = pending.then(async () => {
    // Give React Native time to lay out the body without waiting a frame per equation.
    if (Date.now() - lastYield > 8) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      lastYield = Date.now();
    }
    const { adaptor, document } = await (engine ??= createEngine());
    const result = await document.convertPromise(source, { display, format });
    const elements = adaptor.tags(result, 'svg');
    if (elements.length !== 1) return;
    const [element] = elements;
    adaptor.removeAttribute(element, 'style');
    const svg = adaptor.outerHTML(element);
    if (svg.length > 750_000 ||
        /data-mjx-error|<(?:script|image|foreignObject)\b|\bon\w+=|\bhref=["'](?!#)/i.test(svg)) return;
    const width = Number.parseFloat(adaptor.getAttribute(element, 'width') ?? '');
    const height = Number.parseFloat(adaptor.getAttribute(element, 'height') ?? '');
    if (width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)) {
      return { svg, width, height };
    }
  }).catch(() => undefined);
  pending = conversion.then(() => undefined);
  if (cache.size >= 384) cache.delete(cache.keys().next().value!);
  const entry: { promise: Promise<Equation | undefined>; result?: Equation } = { promise: conversion };
  cache.set(key, entry);
  void conversion.then(result => { entry.result = result; });
  return conversion;
}
