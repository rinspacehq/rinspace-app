import serialize from 'dom-serializer';
import MarkdownIt from 'markdown-it';
import type { ComponentRef } from 'react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import RenderHTML, { HTMLElementModel, HTMLContentModel } from '@native-html/render';
import type { CustomRendererProps, CustomTagRendererRecord, TBlock, TPhrasing, TText } from '@native-html/render';
import { SvgXml } from 'react-native-svg';

import { fromSite, markedSection } from './api';
import { usePalette } from '../inner/ui';
import { MathEquation } from './MathEquation';
import { mathMarkup } from './mathMarkup';
import { storedMarkdownHtml } from './reading';

const markdown = new MarkdownIt({ linkify: true, html: false, breaks: false });
markdown.inline.ruler.before('escape', 'rinspace_math', (state, silent) => {
  const { src, pos, posMax } = state;
  const pair = [
    ['$$', '$$'], ['\\[', '\\]'], ['\\(', '\\)'], ['$', '$'],
  ].find(([start]) => src.startsWith(start, pos));
  if (!pair) return false;
  const [start, close] = pair;
  const display = start === '$$' || start === '\\[';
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
    token.meta = { display };
  }
  state.pos = end + close.length;
  return true;
});
markdown.renderer.rules.rinspace_math = (tokens, index) => {
  const token = tokens[index];
  return mathMarkup(token.content, Boolean(token.meta?.display));
};
const models = {
  svg: HTMLElementModel.fromCustomModel({ tagName: 'svg', contentModel: HTMLContentModel.block }),
  'rin-math-inline': HTMLElementModel.fromCustomModel({ tagName: 'rin-math-inline', contentModel: HTMLContentModel.textual }),
  'rin-math-block': HTMLElementModel.fromCustomModel({ tagName: 'rin-math-block', contentModel: HTMLContentModel.block }),
};

function Diagram({ tnode }: CustomRendererProps<TBlock>) {
  const node = tnode.domNode;
  if (!node || node.type !== 'tag') return null;
  const xml = serialize(node, { xmlMode: true });
  if (/<(?:script|foreignObject|image)\b|\bon\w+=|\bhref=["'](?!#)/i.test(xml)) return null;
  const width = node.attribs.width ?? '100%';
  const height = node.attribs.height ?? '40';
  const toPixels = (value: string, fallback: number) => {
    const n = Number.parseFloat(value);
    if (!Number.isFinite(n)) return fallback;
    if (value.endsWith('ex')) return n * 9;
    if (value.endsWith('em')) return n * 17;
    if (value.endsWith('%')) return fallback;
    return n;
  };
  return (
    <ScrollView horizontal contentContainerStyle={styles.diagram}>
      <SvgXml xml={xml} width={Math.min(2400, Math.max(1, toPixels(width, 320)))} height={Math.min(1300, Math.max(1, toPixels(height, 40)))} />
    </ScrollView>
  );
}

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
  if (source) return markdown.render(source);
  return body.includes('[[RIN_') ? '' : markdown.render(body);
}

type RegisterHeading = (index: number, view: ComponentRef<typeof View> | null) => void;

function AnchoredHeading({ register, ...props }: CustomRendererProps<TBlock> & { register: RegisterHeading }) {
  const view = useRef<ComponentRef<typeof View>>(null);
  const value = props.tnode.attributes['data-rinspace-heading'];
  const index = value === undefined ? NaN : Number(value);
  useLayoutEffect(() => {
    if (!Number.isInteger(index)) return;
    register(index, view.current);
    return () => register(index, null);
  }, [index, register]);
  if (!Number.isInteger(index)) return <props.TDefaultRenderer {...props} />;
  return <View ref={view} collapsable={false} onLayout={() => register(index, view.current)}>
    <props.TDefaultRenderer {...props} />
  </View>;
}

export function ArticleBody({ html, onLink, onHeading, onAnchor }: {
  html: string;
  onLink: (url: string) => void;
  onHeading?: RegisterHeading;
  onAnchor?: (href: string) => boolean;
}) {
  const windowWidth = useWindowDimensions().width;
  const [width, setWidth] = useState(0);
  const contentWidth = width || Math.max(1, Math.min(720, windowWidth - 52));
  const palette = usePalette();
  const source = useMemo(() => ({ html, baseUrl: 'https://rinspace.com' }), [html]);
  const renderers = useMemo<CustomTagRendererRecord>(() => {
    const Formula = ({ tnode }: CustomRendererProps<TBlock | TText | TPhrasing>) => {
      const source = tnode.attributes['data-rin-math-source'];
      if (!source) return null;
      return <MathEquation source={source} format={tnode.attributes['data-rin-math-format'] === 'MathML' ? 'MathML' : 'TeX'}
        label={tnode.attributes['data-rin-math-label'] || source} display={tnode.tagName === 'rin-math-block'}
        contentWidth={contentWidth} publishedSvg={tnode.attributes['data-rin-math-native-svg']} />;
    };
    const base: CustomTagRendererRecord = { svg: Diagram, 'rin-math-inline': Formula, 'rin-math-block': Formula };
    if (!onHeading) return base;
    const Heading = (props: CustomRendererProps<TBlock>) => <AnchoredHeading {...props} register={onHeading} />;
    return { ...base, h1: Heading, h2: Heading, h3: Heading, h4: Heading, h5: Heading, h6: Heading };
  }, [contentWidth, onHeading]);
  const tags = useMemo(() => ({
    a: { color: palette.accent },
    p: { marginTop: 0, marginBottom: 12 },
    pre: { backgroundColor: palette.background, padding: 8, color: palette.text },
    blockquote: { borderLeftWidth: 3, borderColor: palette.line, marginLeft: 0, paddingLeft: 12 },
  }), [palette.accent, palette.background, palette.line, palette.text]);
  return (
    <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      <RenderHTML contentWidth={contentWidth} source={source} customHTMLElementModels={models}
        renderers={renderers}
        ignoredDomTags={['script', 'style', 'iframe', 'object', 'embed', 'form', 'input']}
        enableCSSInlineProcessing={false}
        baseStyle={{ color: palette.text, fontSize: 17, lineHeight: 26 }}
        tagsStyles={tags}
        renderersProps={{ a: { onPress: (_event, href, attributes) => {
          if (attributes.href?.startsWith('#') && onAnchor?.(attributes.href)) return;
          const url = fromSite(href);
          if (url) onLink(url);
        } } }} />
    </View>
  );
}

export function markdownPreview(source: string) {
  return markdown.render(source);
}

const styles = StyleSheet.create({
  diagram: { minHeight: 20, justifyContent: 'center', paddingVertical: 4 },
});
