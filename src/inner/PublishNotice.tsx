import Feather from '@expo/vector-icons/Feather';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t, usePalette } from './ui';

export function PublishNotice({ id, kind, open, dismiss }: {
  id: string;
  kind: 'post' | 'reply' | 'edit';
  open: (id: string) => void;
  dismiss: () => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const timer = setTimeout(dismiss, 12_000);
    return () => clearTimeout(timer);
  }, [dismiss, id]);

  return <View pointerEvents="box-none" style={[styles.overlay, { bottom: insets.bottom + 66 }]}>
    <View style={[styles.notice, { backgroundColor: palette.accent }]}>
      <Text accessibilityLiveRegion="polite" style={[styles.label, { color: palette.onAccent }]}>
        {kind === 'reply' ? t('已回复', 'Reply sent') : kind === 'edit' ? t('已保存修改', 'Changes saved') : t('已发布', 'Post published')}
      </Text>
      <Pressable accessibilityRole="button" testID="rinspace-view-published-post" onPress={() => { dismiss(); open(id); }} style={styles.button}>
        <Text style={{ color: palette.onAccent, fontWeight: '700' }}>{kind === 'reply' ? t('查看回复', 'View reply') : t('查看推文', 'View post')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('关闭提示', 'Dismiss')} onPress={dismiss} style={styles.button}>
        <Feather name="x" size={17} color={palette.onAccent} />
      </Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  notice: { width: '100%', maxWidth: 480, paddingStart: 14, borderRadius: 12, flexDirection: 'row', alignItems: 'center', elevation: 3 },
  label: { flex: 1, paddingVertical: 8, fontWeight: '600' },
  button: { minWidth: 44, minHeight: 48, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
});
