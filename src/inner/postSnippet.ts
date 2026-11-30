import { DomUtils, parseDocument } from 'htmlparser2';

export function postSnippet(html: string) {
  return parseDocument(html).children.map(node => DomUtils.getText(node)).join(' ').replace(/\s+/g, ' ').trim();
}
