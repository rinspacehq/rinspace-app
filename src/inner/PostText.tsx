import { DomUtils, parseDocument } from 'htmlparser2';
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { Image, Text } from 'react-native';
import type { TextProps } from 'react-native';

import { siteOrigin } from '../navigation';
import { secureUrl } from './api';
import { usePalette } from './ui';

type HtmlNode = ReturnType<typeof parseDocument>['children'][number];

function renderNode(node: HtmlNode, key: string, onLink: (url: string) => void, accent: string, world: 'inner' | 'outer'): ReactNode {
  if (node.type === 'text') return node.data;
  if (node.type !== 'tag') return null;
  if (node.name === 'br') return '\n';
  if ((node.attribs.class ?? '').split(' ').includes('invisible')) return null;
  const children = node.children.map((child, index) => renderNode(child, `${key}.${index}`, onLink, accent, world));
  if (node.name === 'a') {
    const url = secureUrl(node.attribs.href);
    if (url) {
      const target = new URL(url);
      if (world === 'inner' && target.origin === siteOrigin && /^(?:\/@|\/tags\/)/.test(target.pathname)) target.searchParams.set('world', 'inner');
      return <Text key={key} accessibilityRole="link" style={{ color: accent }} onPress={() => onLink(target.href)}>{children}</Text>;
    }
  }
  if (node.name === 'strong' || node.name === 'b') return <Text key={key} style={{ fontWeight: '700' }}>{children}</Text>;
  if (node.name === 'em' || node.name === 'i') return <Text key={key} style={{ fontStyle: 'italic' }}>{children}</Text>;
  if (node.name === 'img') {
    const sticker = secureUrl(node.attribs.src);
    if (world === 'outer' && sticker && sticker.startsWith(`${siteOrigin}/assets/rin-stickers/`)) {
      return <Image key={key} source={{ uri: sticker }} accessibilityLabel={node.attribs.alt} style={{ width: 24, height: 24 }} />;
    }
    return node.attribs.alt ?? '';
  }
  return <Text key={key}>{children}{node.name === 'p' || node.name === 'li' || node.name === 'blockquote' ? '\n' : ''}</Text>;
}

export function postSnippet(html: string) {
  return DomUtils.innerText(parseDocument(html)).replace(/\s+/g, ' ').trim();
}

export function PostText({ html, onLink, world = 'inner', style, ...props }: TextProps & { html: string; onLink: (url: string) => void; world?: 'inner' | 'outer' }) {
  const palette = usePalette();
  const nodes = useMemo(() => parseDocument(html).children, [html]);
  return <Text {...props} style={[{ color: palette.text }, style]}>
    {nodes.map((node, index) => renderNode(node, String(index), onLink, palette.accent, world))}
  </Text>;
}
