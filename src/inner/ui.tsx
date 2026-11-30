import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';

export const isChinese = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('zh');
export const t = (zh: string, en: string) => isChinese ? zh : en;

export function usePalette() {
  const dark = useColorScheme() === 'dark';
  return dark
    ? { dark, background: '#101820', surface: '#17212b', text: '#e6edf5', secondary: '#a5b5c5', accent: '#b3d3f2', onAccent: '#14283a', line: '#344352' }
    : { dark, background: '#f8fafc', surface: '#ffffff', text: '#2c3e50', secondary: '#526477', accent: '#295575', onAccent: '#ffffff', line: '#d4dee7' };
}

export function IconButton({ name, label, onPress, filled, disabled, testID }: {
  name: ComponentProps<typeof Feather>['name'];
  label: string;
  onPress: () => void;
  filled?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [styles.icon, { borderColor: palette.line, backgroundColor: filled ? palette.accent : palette.surface, opacity: pressed || disabled ? 0.6 : 1 }]}
      onPress={onPress}
    >
      <Feather name={name} size={18} color={filled ? palette.onAccent : palette.text} />
    </Pressable>
  );
}

export function Action({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const palette = usePalette();
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.action, { backgroundColor: palette.accent, opacity: disabled || pressed ? 0.55 : 1 }]}>
      <Text style={{ color: palette.onAccent, fontSize: 15, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function Feedback({ loading, message, retry }: { loading?: boolean; message?: string; retry?: () => void }) {
  const palette = usePalette();
  return (
    <View style={styles.feedback} accessibilityLiveRegion="polite">
      {loading && <ActivityIndicator color={palette.accent} accessibilityLabel={t('加载中', 'Loading')} />}
      {message && <Text style={{ color: palette.secondary, textAlign: 'center' }}>{message}</Text>}
      {retry && <Action label={t('重试', 'Retry')} onPress={retry} />}
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 20 },
  action: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, minHeight: 44, borderRadius: 24 },
  feedback: { padding: 24, gap: 12, alignItems: 'center', justifyContent: 'center' },
});
