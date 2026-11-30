import Feather from '@expo/vector-icons/Feather';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { PollLimits } from './api';
import type { PollDraft } from './polls';
import { IconButton, t, usePalette } from './ui';

const durations = [
  { seconds: 3600, label: t('1 小时', '1 hour') },
  { seconds: 86400, label: t('1 天', '1 day') },
  { seconds: 259200, label: t('3 天', '3 days') },
  { seconds: 604800, label: t('7 天', '7 days') },
];

export function PollEditor({ draft, limits, disabled, update, remove }: {
  draft: PollDraft; limits: PollLimits; disabled: boolean; update: (draft: PollDraft) => void; remove: () => void;
}) {
  const palette = usePalette();
  const options = draft.options.map(option => option.trim());
  const duplicates = options.every(Boolean) && new Set(options).size !== options.length;
  const available = durations.filter(option => option.seconds >= limits.min_expiration && option.seconds <= limits.max_expiration);
  if (!available.some(option => option.seconds === draft.expires_in) && draft.expires_in >= limits.min_expiration && draft.expires_in <= limits.max_expiration) {
    const minutes = Math.ceil(draft.expires_in / 60);
    available.push({ seconds: draft.expires_in, label: t(`${minutes} 分钟`, `${minutes} min`) });
  }

  return <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.line }]}>
    <View style={styles.row}>
      <Text accessibilityRole="header" style={[styles.heading, { color: palette.text }]}>{t('投票', 'Poll')}</Text>
      <IconButton name="x" label={t('移除投票', 'Remove poll')} onPress={remove} disabled={disabled} />
    </View>
    {draft.options.map((option, index) => {
      const label = t(`选项 ${index + 1}`, `Option ${index + 1}`);
      return <View key={index} style={styles.row}>
        <TextInput value={option} accessibilityLabel={label} placeholder={label} editable={!disabled}
          placeholderTextColor={palette.secondary} style={[styles.input, { color: palette.text, borderColor: palette.line }]}
          maxLength={limits.max_characters_per_option * 2}
          onChangeText={text => update({ ...draft, options: draft.options.map((choice, i) => i === index
            ? Array.from(text).slice(0, limits.max_characters_per_option).join('') : choice) })} />
        {draft.options.length > 2 && <IconButton name="minus" label={t(`删除选项 ${index + 1}`, `Remove option ${index + 1}`)} disabled={disabled}
          onPress={() => update({ ...draft, options: draft.options.filter((_, i) => i !== index) })} />}
      </View>;
    })}
    {duplicates && <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>
      {t('请填写不同的选项', 'Each option must be different')}
    </Text>}
    {draft.options.length < limits.max_options && <Pressable accessibilityRole="button" disabled={disabled}
      onPress={() => update({ ...draft, options: [...draft.options, ''] })} style={styles.button}>
      <Feather name="plus" color={palette.accent} size={17} />
      <Text style={{ color: palette.accent }}>{t('添加选项', 'Add option')}</Text>
    </Pressable>}
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: draft.multiple, disabled }}
      disabled={disabled} onPress={() => update({ ...draft, multiple: !draft.multiple })} style={styles.button}>
      <Feather name={draft.multiple ? 'check-square' : 'square'} size={18} color={palette.accent} />
      <Text style={{ color: palette.text }}>{t('允许多选', 'Allow multiple choices')}</Text>
    </Pressable>
    <Text style={{ color: palette.secondary }}>{t('投票时长', 'Poll duration')}</Text>
    <View style={styles.durations}>
      {available.map(({ seconds, label }) => <Pressable key={seconds} accessibilityRole="radio" disabled={disabled}
        accessibilityState={{ checked: draft.expires_in === seconds, disabled }}
        onPress={() => update({ ...draft, expires_in: seconds })}
        style={[styles.duration, { borderColor: draft.expires_in === seconds ? palette.accent : palette.line }]}>
        <Text style={{ color: draft.expires_in === seconds ? palette.accent : palette.secondary }}>{label}</Text>
      </Pressable>)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heading: { flex: 1, fontSize: 17, fontWeight: '700' },
  input: { flex: 1, minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 10 },
  button: { minHeight: 44, flexDirection: 'row', gap: 8, alignItems: 'center' },
  durations: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  duration: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 8 },
});
