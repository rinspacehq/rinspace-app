import katex from 'katex';
import MarkdownIt from 'markdown-it';

import { markedSection } from './api.ts';
import { storedMarkdownHtml } from './reading.ts';

const markdown = new MarkdownIt({ linkify: true, html: false, breaks: false });
markdown.inline.ruler.before('escape', 'rinspace_math', (state, silent) => {
  const { src, pos, posMax } = state;
  const pair = [['$$', '$$'], ['\\[', '\\]'], ['\\(', '\\)'], ['$', '$']]
    .find(([start]) => src.startsWith(start, pos));
  if (!pair) return false;
  const [start, close] = pair;
  const offset = pos + start.length;
  if (start === '$' && /\s/.test(src[offset] ?? ' ')) return false;
  let end = src.indexOf(close, offset);
  while (end >= 0 && src[end - 1] === '\\' && close === '$') end = src.indexOf(close, end + 1);
  if (end <= offset || end + close.length > posMax) return false;
  if (start === '$' && (/\s/.test(src[end - 1]) || /\d/.test(src[end + 1] ?? ''))) return false;
  const formula = src.slice(offset, end).trim();
  if (!formula) return false;
  if (!silent) {
    const token = state.push('rinspace_math', '', 0);
    token.content = formula;
    token.meta = { display: start === '$$' || start === '\\[' };
  }
  state.pos = end + close.length;
  return true;
});
markdown.renderer.rules.rinspace_math = (tokens, index) => {
  const token = tokens[index];
  if (token.content.length > 6000) return markdown.utils.escapeHtml(token.content);
  return katex.renderToString(token.content, {
    output: 'mathml', displayMode: Boolean(token.meta?.display), throwOnError: false, trust: false, maxExpand: 1000,
  });
};

export function articleHTML(body: string, useServerRender?: boolean) {
  if (useServerRender) {
    const html = storedMarkdownHtml(markedSection(body, 'RIN_MARKDOWN_RENDER'));
    if (html) return html;
  }
  for (const marker of ['RIN_MARKDOWN', 'RIN_WRITER']) {
    const html = markedSection(body, marker);
    if (html) return html;
  }
  const source = markedSection(body, 'RIN_MARKDOWN_SOURCE');
  if (source) return markdownPreview(source);
  return body.includes('[[RIN_') ? '' : markdownPreview(body);
}

export function markdownPreview(source: string) {
  return markdown.render(source);
}
