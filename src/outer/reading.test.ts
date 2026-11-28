import assert from 'node:assert/strict';
import { test } from 'node:test';
import { articleOutline, parseReadingPosition, positionAt, readingDestination, readingVersion } from './reading.ts';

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

test('keeps both inline and display MathJax formula sources visible in native articles', () => {
  const html = '<p>before <span data-rin-math-engine="mathjax-chtml" data-rin-math-source="x &lt; y">' +
    '<mjx-container><mjx-c>x</mjx-c></mjx-container></span> after</p>' +
    '<div class="rin-math-display" data-rin-math-engine="mathjax-chtml" data-rin-math-source="&amp;sum">' +
    '<mjx-container>hidden</mjx-container></div><p>end</p>';
  const outline = articleOutline(html);
  assert.equal(outline.hasTextFormulas, true);
  assert.equal(outline.html, '<p>before <code>x &lt; y</code> after</p><pre>&amp;sum</pre><p>end</p>');
});
