import Feather from '@expo/vector-icons/Feather';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t, usePalette } from './ui';

export function PublishNotice({ id, kind, open, dismiss, inline = false }: {
  id: string;
  kind: 'post' | 'reply' | 'edit';
  open: (id: string) => void;
  dismiss: () => void;
  inline?: boolean;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const foreground = inline ? palette.accent : palette.onAccent;
  return <View pointerEvents="box-none" style={inline ? styles.placement : [styles.overlay, { bottom: insets.bottom + 66 }]}>
    <View testID="rinspace-publish-notice" style={[styles.notice, inline ? styles.inline : styles.toast,
      { backgroundColor: inline ? palette.background : palette.accent }]}>
      <Text accessibilityLiveRegion="polite" style={[styles.label, { color: foreground }]}>
        {kind === 'reply' ? t('已回复', 'Reply sent') : kind === 'edit' ? t('已保存修改', 'Changes saved') : t('已发布', 'Post published')}
      </Text>
      <Pressable accessibilityRole="button" testID="rinspace-view-published-post" onPress={() => { dismiss(); open(id); }} style={styles.button}>
        <Text style={{ color: foreground, fontWeight: '700' }}>{kind === 'reply' ? t('查看回复', 'View reply') : t('查看推文', 'View post')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('关闭提示', 'Dismiss')} onPress={dismiss} style={styles.button}>
        <Feather name="x" size={17} color={foreground} />
      </Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  placement: { alignItems: 'center' },
  overlay: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  notice: { width: '100%', paddingStart: 14, borderRadius: 12, flexDirection: 'row', alignItems: 'center' },
  inline: { maxWidth: 760 },
  toast: { maxWidth: 480, elevation: 3 },
  label: { flex: 1, paddingVertical: 8, fontWeight: '600' },
  button: { minWidth: 44, minHeight: 48, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
});
