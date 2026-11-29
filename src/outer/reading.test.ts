import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { articleOutline, parseReadingPosition, positionAt, readingDestination, readingVersion, storedMarkdownHtml } from './reading.ts';
import { bodyBridge, bodyDocument, bodyOrigin, isBodySource, readBodyMessage } from './bodyDocument.ts';
import { markdownPreview } from './articleMarkup.ts';
import { loadAuthorAvatar } from './authorProfiles.ts';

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

test('adds headings while preserving the already typeset CHTML on the web rendering path', () => {
  const html = '<p>before <span data-rin-math-engine="mathjax-chtml" data-rin-math-source="x &lt; y">' +
    '<mjx-container><mjx-c>x</mjx-c></mjx-container></span> after</p>' +
    '<div class="rin-math-display" data-rin-math-engine="mathjax-chtml" data-rin-math-source="&amp;sum">' +
    '<mjx-container>hidden</mjx-container></div><p>end</p>';
  assert.equal(articleOutline('<h2>Math</h2>' + html).html, '<h2 data-rinspace-heading="0">Math</h2>' + html);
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

test('retains math CSS and MathML and removes executable publication elements', () => {
  const stylesheet = '<style data-rin-math-engine="mathjax-chtml">mjx-c{display:inline-block}</style>';
  const math = '<mjx-container><mjx-c class="mjx-c3A9"></mjx-c></mjx-container>';
  const document = bodyDocument(stylesheet + math + '<img src="/cover.png" ONERROR="bad()">' +
    '<script>bad()</script><iframe src="https://bad.invalid"></iframe><a href="javascript:bad()">X</a>' +
    '<svg viewBox="0 0 10 10"><path d="M0 0 L1 1"></path></svg>', {
    text: '#345', surface: '#fff', line: '#ccc', accent: '#456', dark: false,
  }, 1);
  assert.ok(document.includes(stylesheet) && document.includes(math));
  assert.match(document, /<img src="https:\/\/rinspace.com\/cover.png">/);
  assert.match(document, /<svg viewBox="0 0 10 10">/);
  assert.doesNotMatch(document, /bad\(\)|<iframe/);
  assert.equal((document.match(/<script>/g) ?? []).length, 1);
  assert.ok(document.includes(`script-src 'sha256-${createHash('sha256').update(bodyBridge).digest('base64')}'`));
  assert.match(markdownPreview('The value is $\\frac{x}{2}$. `$code$`'), /<math[\s>].*<mfrac>/);
  assert.match(markdownPreview('`$code$`'), /<code>\$code\$<\/code>/);
});

test('validates measured document height and navigation messages', () => {
  assert.ok(isBodySource(bodyOrigin));
  assert.ok(isBodySource(new URL(bodyOrigin).origin));
  assert.ok(isBodySource('about:blank'));
  assert.ok(!isBodySource('https://rinspace.com/'));
  const filtered = { kind: 'layout', height: 1200, headings: [[0, 0], [1, 44]] };
  assert.deepEqual(readBodyMessage(JSON.stringify(filtered)), filtered);
  assert.equal(readBodyMessage('{"kind":"layout","height":1,"headings":[[0,-1]]}'), undefined);
  assert.deepEqual(readBodyMessage('{"kind":"link","href":"#section","anchor":130}'), { kind: 'link', href: '#section', anchor: 130 });
  assert.equal(readBodyMessage('{"kind":"link","href":"#section","anchor":10000000}'), undefined);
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
