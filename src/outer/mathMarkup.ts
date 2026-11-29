export type MathFormat = 'TeX' | 'MathML';

function escaped(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function mathMarkup(source: string, display: boolean, format: MathFormat = 'TeX', label = source) {
  const tag = display ? 'rin-math-block' : 'rin-math-inline';
  return `<${tag} data-rin-math-source="${escaped(source)}" data-rin-math-format="${format}" data-rin-math-label="${escaped(label)}">${escaped(label)}</${tag}>`;
}
