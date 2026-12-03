import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { usePalette } from '../inner/ui';

export function AccountAvatar({ uri, name, size, icon = 'user' }: {
  uri?: string;
  name?: string;
  size: number;
  icon?: 'user' | 'menu';
}) {
  const palette = usePalette();
  const [failed, setFailed] = useState<string>();
  const initial = Array.from(name?.trim() ?? '')[0]?.toUpperCase();
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: palette.background }]}>
    {initial ? <Text style={{ color: palette.accent, fontSize: Math.round(size * 0.43), fontWeight: '700' }}>{initial}</Text>
      : <Feather name={icon} size={Math.round(size * 0.57)} color={palette.secondary} />}
    {uri && uri !== failed ? <Image key={uri} source={{ uri }} style={StyleSheet.absoluteFill}
      onError={() => setFailed(uri)} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 },
});
