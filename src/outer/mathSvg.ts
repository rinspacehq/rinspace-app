import { loadSvgFont } from './mathSvgFonts.ts';
import type { MathFormat } from './mathMarkup.ts';

type Equation = { svg: string; width: number; height: number };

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
const cache = new Map<string, Promise<Equation | undefined>>();

export function typesetMath(source: string, display: boolean, format: MathFormat = 'TeX') {
  if (!source.trim() || source.length > 6000) return Promise.resolve(undefined);
  const key = JSON.stringify([source, display, format]);
  const cached = cache.get(key);
  if (cached) return cached;
  const conversion = pending.then(async () => {
    // Yield between formulas so a long article can still scroll or navigate.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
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
  if (cache.size >= 192) cache.delete(cache.keys().next().value!);
  cache.set(key, conversion);
  return conversion;
}
