import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, useWindowDimensions } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { usePalette } from '../inner/ui';
import type { MathFormat } from './mathMarkup';
import { typesetMath } from './mathSvg';

export function MathEquation({ source, display, contentWidth, label, format }: {
  source: string; display: boolean; contentWidth: number; label: string; format: MathFormat;
}) {
  const palette = usePalette();
  const { fontScale } = useWindowDimensions();
  const [equation, setEquation] = useState<Awaited<ReturnType<typeof typesetMath>>>();
  useEffect(() => {
    let active = true;
    setEquation(undefined);
    void typesetMath(source, display, format).then(next => { if (active) setEquation(next); });
    return () => { active = false; };
  }, [display, format, source]);
  const xml = useMemo(() => equation?.svg.replaceAll('currentColor', palette.text), [equation, palette.text]);
  if (!equation || !xml) return <Text style={{ color: palette.text, fontFamily: 'monospace' }}>{label}</Text>;
  const unit = 7.6 * fontScale;
  const naturalWidth = Math.min(2200, equation.width * unit);
  const width = display ? naturalWidth : Math.min(naturalWidth, contentWidth);
  const height = Math.min(620, equation.height * width / equation.width);
  const svg = <SvgXml xml={xml} width={width} height={height} accessible accessibilityLabel={label} testID="rinspace-native-equation" />;
  return display ? <ScrollView horizontal directionalLockEnabled showsHorizontalScrollIndicator={width > contentWidth}
    contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 8 }}>{svg}</ScrollView> : svg;
}
