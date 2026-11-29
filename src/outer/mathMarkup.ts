export type MathFormat = 'TeX' | 'MathML';

function escaped(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function mathMarkup(source: string, display: boolean, format: MathFormat = 'TeX', label = source, prebuilt?: string) {
  const tag = display ? 'rin-math-block' : 'rin-math-inline';
  const svg = prebuilt && prebuilt.length <= 48 * 1024 ? ` data-rin-math-native-svg="${escaped(prebuilt)}"` : '';
  return `<${tag} data-rin-math-source="${escaped(source)}" data-rin-math-format="${format}" data-rin-math-label="${escaped(label)}"${svg}>${escaped(label)}</${tag}>`;
}
