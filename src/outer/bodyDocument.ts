import serialize from 'dom-serializer';
import { DomUtils, parseDocument } from 'htmlparser2';

import { siteOrigin } from '../navigation.ts';
import { fromSite } from './api.ts';

export const bodyOrigin = 'https://reader.rinspace.invalid/';

export function isBodySource(url: string) {
  // Android's message listener reports the origin, while iOS can report the document URL.
  return url === bodyOrigin || url === bodyOrigin.slice(0, -1) || url === 'about:blank';
}

const forbidden = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'meta', 'base', 'link',
  'form', 'input', 'button', 'textarea', 'select', 'template', 'foreignobject']);
const urlAttributes = new Set(['src', 'href', 'poster', 'cite', 'xlink:href']);

function bodyFragment(html: string) {
  const doc = parseDocument(html, { lowerCaseAttributeNames: false });
  function clean(nodes: typeof doc.children) {
    for (const node of [...nodes]) {
      if (!DomUtils.isTag(node)) continue;
      if (forbidden.has(node.name) || (node.name === 'style' && node.attribs['data-rin-math-engine'] !== 'mathjax-chtml')) {
        DomUtils.removeElement(node);
        continue;
      }
      for (const name of Object.keys(node.attribs)) {
        const key = name.toLowerCase();
        const value = node.attribs[name]?.trim();
        if (key.startsWith('on') || ['srcdoc', 'srcset', 'formaction', 'ping', 'autoplay', 'target', 'download'].includes(key)) {
          delete node.attribs[name];
        } else if (urlAttributes.has(key) && !(key.endsWith('href') && value.startsWith('#'))) {
          const target = value ? fromSite(value) : undefined;
          if (!target || node.name === 'use') delete node.attribs[name];
          else node.attribs[name] = target;
        }
      }
      clean(node.children);
    }
  }
  clean(doc.children);
  return serialize(doc.children, { encodeEntities: 'utf8' });
}

const bridgeHash = 'sha256-uw9tRhu7Buyvne8pqXjGBaIhp8/vBA4xjlqITwO0EEk=';
const policy = ["default-src 'none'", `script-src '${bridgeHash}'`, "style-src 'unsafe-inline'",
  'img-src https:', `font-src ${siteOrigin}`, 'media-src https:', `base-uri ${siteOrigin}`, "form-action 'none'"].join('; ');

export function bodyDocument(html: string, theme: { text: string; surface: string; line: string; accent: string; dark: boolean }, scale: number) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}"><base href="${siteOrigin}/"><style>
:root{color-scheme:${theme.dark ? 'dark' : 'light'}}
html,body{margin:0;padding:0;background:${theme.surface};color:${theme.text};font:${17 * scale}px/1.58 system-ui,sans-serif}
main{display:flow-root;overflow-wrap:anywhere}
p{margin:0 0 .8em}h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1em 0 .55em}
main>:first-child{margin-top:0}a{color:${theme.accent}}
blockquote{margin:1em 0;border-inline-start:3px solid ${theme.line};padding-inline-start:.75em}
ul,ol{padding-inline-start:1.5em}figure{margin:1em 0}img,svg,video{max-inline-size:100%;height:auto}
mjx-container svg{max-inline-size:none}mjx-container[display], .rin-math-display{overflow-x:auto;overflow-y:hidden}
code,pre{font-family:ui-monospace,monospace}pre,table{display:block;max-inline-size:100%;overflow-x:auto}
pre{padding:.75em;border-radius:.4em;background:${theme.dark ? '#111a22' : '#f3f6f9'}}
table{border-collapse:collapse}td,th{border:1px solid ${theme.line};padding:.35em .5em}
hr{border:0;border-top:1px solid ${theme.line}}math{overflow-wrap:normal}
</style></head><body><main id="rinspace-publication-body">${bodyFragment(html)}</main><script>${bodyBridge}</script></body></html>`;
}

export const bodyBridge = `(() => {
  const root = document.getElementById('rinspace-publication-body');
  const bridge = window.ReactNativeWebView;
  if (!root || !bridge || root.dataset.rinBridge) return;
  root.dataset.rinBridge = 'ready';
  const send = (message) => bridge.postMessage(JSON.stringify(message));
  let last = '';
  let frame = 0;
  const report = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const box = root.getBoundingClientRect();
      const headings = [...root.querySelectorAll('[data-rinspace-heading]')].slice(0, 1200).map(node =>
        [Number(node.getAttribute('data-rinspace-heading')), Math.max(0, node.getBoundingClientRect().top - box.top)]);
      const message = JSON.stringify({ kind: 'layout', height: Math.ceil(box.height), headings });
      if (message !== last) { last = message; bridge.postMessage(message); }
    });
  };
  new ResizeObserver(report).observe(root);
  document.fonts?.ready.then(report);
  window.addEventListener('resize', report);
  root.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!link) return;
    event.preventDefault();
    const href = link.getAttribute('href');
    if (!href) return;
    let anchor;
    if (href.startsWith('#')) {
      try {
        const target = document.getElementById(decodeURIComponent(href.slice(1)));
        if (target && root.contains(target)) anchor = Math.max(0, target.getBoundingClientRect().top - root.getBoundingClientRect().top);
      } catch {}
    }
    send({ kind: 'link', href, anchor });
  });
  report();
})(); true;`;

type BodyMessage = {kind: 'layout'; height: number; headings: [number, number][]} |
  {kind: 'link'; href: string; anchor?: number};
const validOffset = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 2_000_000;

export function readBodyMessage(data: string): BodyMessage | undefined {
  if (data.length > 90_000) return;
  try {
    const message = JSON.parse(data);
    if (message?.kind === 'link' && typeof message.href === 'string' && message.href.length <= 4096 &&
      (message.anchor === undefined || validOffset(message.anchor))) return message;
    if (message?.kind === 'layout' && validOffset(message.height) && Array.isArray(message.headings) && message.headings.length <= 1200 &&
      message.headings.every((pair: unknown) => Array.isArray(pair) && pair.length === 2 && Number.isInteger(pair[0]) && pair[0] >= 0 && validOffset(pair[1]))) return message;
  } catch {
    return;
  }
}
