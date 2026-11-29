import assert from 'node:assert/strict';
import { test } from 'node:test';
import { articleOutline, parseReadingPosition, positionAt, readingDestination, readingVersion, storedMarkdownHtml } from './reading.ts';
import { cachedMath, typesetMath } from './mathSvg.ts';
import { readPublishedMath } from './publishedMath.ts';
import { loadAuthorAvatar } from './authorProfiles.ts';
import { DomUtils, parseDocument } from 'htmlparser2';

test('annotates real article headings without rewriting formulas or duplicate IDs', () => {
  const svg = '<svg viewBox="0 0 40 40"><clipPath id="x"><path/></clipPath><text>f(x)</text></svg>';
  const outline = articleOutline(`${svg}<H2 id="proof">证明 &amp; 讨论</H2><h2 id="proof">再次证明</h2><section><h3>结论</h3></section>`);
  assert.ok(outline.html.startsWith(svg));
  assert.match(outline.html, /<H2 data-rinspace-heading="0" id="proof">/);
  assert.deepEqual(outline.headings.map(({ title, level }) => [title, level]), [['证明 & 讨论', 2], ['再次证明', 2], ['结论', 3]]);
  assert.notEqual(outline.headings[0].key, outline.headings[1].key);
  assert.equal(articleOutline('<template><h2>ignored</h2></template><h2>  </h2>').headings.length, 0);
});

test('restores a reading position by heading after a published revision', () => {
  const old = articleOutline('<h2 id="proof">Proof</h2><h2>Conclusion</h2>');
  const newer = articleOutline('<h2>Introduction</h2><h2 id="proof">The proof</h2><h2>Conclusion</h2>');
  const record = positionAt('v1', 190, new Map([[old.headings[0].key, 140], [old.headings[1].key, 320]]));
  assert.deepEqual(parseReadingPosition(JSON.stringify(record)), record);
  assert.equal(readingDestination(record, 'v2', newer.headings, new Map()), undefined);
  assert.equal(readingDestination(record, 'v2', newer.headings, new Map([[newer.headings[1].key, 500]])), 550);
  assert.equal(readingDestination(record, 'v2', newer.headings, new Map([[newer.headings[1].key, 500], [newer.headings[2].key, 525]])), 524);
  assert.equal(readingDestination(record, 'v2', [], new Map()), 0);
  assert.equal(readingDestination(record, 'v1', [], new Map()), 190);
  assert.equal(parseReadingPosition('{"version":"v1","offset":-1}'), undefined);
  assert.notEqual(readingVersion('<h2>A</h2>'), readingVersion('<h2>B</h2>'));
});

test('preserves both inline and display MathJax sources for the native renderer', () => {
  const html = '<p>before <span data-rin-math-engine="mathjax-chtml" data-rin-math-source="x &lt; y">' +
    '<mjx-container><mjx-c>x</mjx-c></mjx-container></span> after</p>' +
    '<div class="rin-math-display" data-rin-math-engine="mathjax-chtml" data-rin-math-source="&amp;sum">' +
    '<mjx-container>hidden</mjx-container></div><p>end</p>';
  const outline = articleOutline(html);
  assert.match(outline.html, /<p>before <rin-math-inline data-rin-math-source="x &lt; y"[^>]*>x &lt; y<\/rin-math-inline> after<\/p>/);
  assert.match(outline.html, /<rin-math-block data-rin-math-source="&amp;sum"[^>]*>&amp;sum<\/rin-math-block><p>end<\/p>/);
  assert.doesNotMatch(outline.html, /mjx-container/);
});

test('reads HTML from a final published Markdown bundle and rejects a mismatched source', () => {
  const hash = 'a'.repeat(64);
  const fragment = '<h2>可测空间</h2><p>100% · $x$</p>';
  const page = { fragment, fragmentFormat: 'html', sourcePath: 'main.md', dependencyHashes: [hash] };
  const stored = {
    schemaVersion: 'rin-markdown-article-render/v1', entrypoint: 'main.md', sourceSha256: hash,
    result: {
      schemaVersion: 'rin-render-result/v1', contentKind: 'markdown', engine: 'rin-markdown', projectHash: hash, resultHash: hash,
      inline: {
        schemaVersion: 'rin-document-bundle/v2', state: 'final', contentKind: 'markdown', documentEngine: 'rin-markdown',
        projectHash: hash, bundleHash: hash, pages: [page],
      },
    },
  };
  const encode = () => Buffer.from(JSON.stringify(stored)).toString('base64url');
  assert.equal(storedMarkdownHtml(encode()), fragment);
  page.sourcePath = 'other.md';
  assert.equal(storedMarkdownHtml(encode()), '');
  assert.equal(storedMarkdownHtml('invalid input'), '');
});

test('typesets TeX and MathML as standalone vector formulas', async () => {
  const source = '<math display="block"><mfrac><mi>x</mi><mn>2</mn></mfrac></math>';
  const outline = articleOutline(source);
  assert.match(outline.html, /^<rin-math-block .*data-rin-math-format="MathML"/);
  for (const result of await Promise.all([
    typesetMath('\\frac{\\mathbb{R}}{x^2}', false),
    typesetMath('\\begin{aligned}a&=b+c\\\\d&=\\sum_{n=1}^{N}n\\end{aligned}', true),
    typesetMath(source, true, 'MathML'),
  ])) {
    assert.ok(result && result.width > 0 && result.height > 0);
    assert.match(result.svg, /^<svg\b.*<path\b/s);
  }
  assert.equal(await typesetMath('\\begin{broken}', true), undefined);
});

test('keeps every symbol of an inline formula in one SVG at its natural width', async () => {
  const result = await typesetMath('x\\in\\mathbb{R}', false);
  assert.ok(result && result.width > 3);
  assert.equal([...result.svg.matchAll(/<svg\b/g)].length, 1);
  assert.equal([...result.svg.matchAll(/<path\b/g)].length, 3);
  assert.doesNotMatch(result.svg, /mjx-break/);
  assert.equal(cachedMath('x\\in\\mathbb{R}', false, 'TeX'), result);
});

test('reads the published vector through the native HTML projection before loading MathJax', () => {
  const svg = '<svg width="4ex" height="2ex" viewBox="0 -705 1700 850"><path d="M0 0h10v10Z" fill="currentColor"></path></svg>';
  const attribute = svg.replaceAll('"', '&quot;');
  const markup = `<p><span data-rin-math-engine="mathjax-chtml" data-rin-math-source="f(x)"><mjx-container data-rin-math-native-svg="${attribute}">serialized browser markup</mjx-container></span></p>`;
  const projected = parseDocument(articleOutline(markup).html);
  const formula = DomUtils.findOne(node => node.name === 'rin-math-inline', projected.children);
  assert.deepEqual(readPublishedMath(formula?.attribs['data-rin-math-native-svg']), { svg, width: 4, height: 2 });
  assert.equal(readPublishedMath(svg.replace('<path ', '<image href="https://example.invalid" ')), undefined);
  assert.equal(readPublishedMath(svg.replace('<path ', '<path onload="run()" ')), undefined);
  assert.equal(readPublishedMath(svg.replace('currentColor', 'url(https://example.invalid)')), undefined);
});

test('looks up one public avatar for cards sharing an author', async context => {
  let requests = 0;
  context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    requests += 1;
    const target = new URL(url);
    assert.equal(target.href, 'https://rinspace.com/api/personal/user/info?username=test-author');
    assert.equal(options.credentials, 'omit');
    return Response.json({ avatar: '/avatars/test.png' });
  });
  assert.deepEqual(await Promise.all([loadAuthorAvatar('test-author'), loadAuthorAvatar('test-author')]),
    ['https://rinspace.com/avatars/test.png', 'https://rinspace.com/avatars/test.png']);
  assert.equal(await loadAuthorAvatar('test-author'), 'https://rinspace.com/avatars/test.png');
  assert.equal(requests, 1);
});
