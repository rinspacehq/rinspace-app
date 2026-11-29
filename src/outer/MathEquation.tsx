import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, useWindowDimensions } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { usePalette } from '../inner/ui';
import type { MathFormat } from './mathMarkup';
import { cachedMath, typesetMath } from './mathSvg';
import { readPublishedMath } from './publishedMath';

export function MathEquation({ source, display, contentWidth, label, format, publishedSvg }: {
  source: string; display: boolean; contentWidth: number; label: string; format: MathFormat; publishedSvg?: string;
}) {
  const palette = usePalette();
  const { fontScale } = useWindowDimensions();
  const published = useMemo(() => readPublishedMath(publishedSvg), [publishedSvg]);
  const cached = published ?? cachedMath(source, display, format);
  const [legacy, setLegacy] = useState<{ source: string; display: boolean; format: MathFormat; equation: Awaited<ReturnType<typeof typesetMath>> }>();
  useEffect(() => {
    if (cached) return;
    let active = true;
    void typesetMath(source, display, format).then(equation => {
      if (active) setLegacy({ source, display, format, equation });
    });
    return () => { active = false; };
  }, [cached, display, format, source]);
  const legacyResult = legacy?.source === source && legacy.display === display && legacy.format === format ? legacy : undefined;
  const equation = cached ?? legacyResult?.equation;
  const xml = useMemo(() => equation?.svg.replaceAll('currentColor', palette.text), [equation, palette.text]);
  if (!equation || !xml) return <Text accessibilityLabel={label} style={{ color: palette.secondary, fontFamily: 'monospace' }}>
    {legacyResult ? label : '…'}
  </Text>;
  const unit = 7.6 * fontScale;
  const naturalWidth = Math.min(2200, equation.width * unit);
  const width = display ? naturalWidth : Math.min(naturalWidth, contentWidth);
  const height = Math.min(620, equation.height * width / equation.width);
  const svg = <SvgXml xml={xml} width={width} height={height} accessible accessibilityLabel={label}
    testID={published ? 'rinspace-native-equation-published' : 'rinspace-native-equation'} />;
  return display ? <ScrollView horizontal directionalLockEnabled showsHorizontalScrollIndicator={width > contentWidth}
    contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 8 }}>{svg}</ScrollView> : svg;
}
