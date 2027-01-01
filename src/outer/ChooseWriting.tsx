import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { StackNav } from '../inner/Screen';
import { request } from '../inner/api';
import { Feedback, IconButton, t, usePalette } from '../inner/ui';
import { hasLegacyArticleDraft } from './Editor';
import type { useOuterSession } from './auth';
import { choices, creationRoot, kinds } from './writing';
import type { WritingCapability, WritingChoice } from './writing';

const labels = { latex: 'LaTeX', markdown: 'Markdown', typst: 'Typst' };

export function ChooseWriting({ navigation, auth }: { navigation: StackNav; auth: ReturnType<typeof useOuterSession> }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [available, setAvailable] = useState<WritingChoice[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [legacy, setLegacy] = useState<string[]>([]);
  const actor = auth.user?.id;
  const session = auth.getSessionId();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const owners = actor ? [actor, 'local'] : ['local'];
    setLegacy([]);
    setFailed(false);
    setAvailable(undefined);
    void Promise.all(owners.map(value => hasLegacyArticleDraft(value))).then(found => {
      if (!signal.aborted) setLegacy(owners.filter((_, index) => found[index]));
    });
    void (async () => {
      const token = await auth.getToken();
      if (!token || !session || session !== auth.getSessionId()) throw new Error('Account changed');
      const cap = await request<WritingCapability>(creationRoot + '/capability', { signal, redirect: 'error' }, token);
      if (!signal.aborted) setAvailable(choices(cap));
    })().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [actor, session, attempt]);

  return <View style={styles.layer}>
    <Pressable style={StyleSheet.absoluteFill} onPress={navigation.goBack} accessibilityLabel={t('关闭', 'Close')} />
    <View style={[styles.sheet, { backgroundColor: palette.surface, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t('创作', 'Create')}</Text>
        <IconButton name="x" label={t('关闭', 'Close')} onPress={navigation.goBack} />
      </View>
      <ScrollView>
        {failed ? <Feedback message={t('暂时无法读取创作权限', 'Could not load writing access')} retry={() => retry(n => n + 1)} />
          : !available ? <Feedback loading /> : !available.length && <Feedback message={t('暂无创作权限', 'Writing access unavailable')} />}
        {kinds.map(kind => {
          const items = available?.filter(item => item.kind === kind);
          if (!items?.length) return null;
          const label = kind === 'article' ? t('文章', 'Article') : t('书籍', 'Book');
          return <View key={kind} style={styles.group}>
            <Text style={[styles.subtitle, { color: palette.text }]}>{label}</Text>
            <View style={styles.formats}>
              {items.map(choice => <Pressable key={choice.format} accessibilityRole="button"
                accessibilityLabel={label + ' · ' + labels[choice.format]} testID={'write-' + kind + '-' + choice.format}
                onPress={() => navigation.replace('Writing', { choice })}
                style={({ pressed }) => [styles.format, { backgroundColor: pressed ? palette.line : palette.background }]}>
                <Text style={{ color: palette.accent, fontWeight: '600' }}>{labels[choice.format]}</Text>
              </Pressable>)}
            </View>
          </View>;
        })}
        {legacy.map(legacyOwner => <Pressable key={legacyOwner} style={styles.legacy} accessibilityRole="button"
          onPress={() => navigation.replace('ArticleEditor', { legacyOwner })}>
          <Text style={{ color: palette.accent }}>{legacyOwner === 'local' ? t('恢复本机访客草稿', 'Recover device guest draft') : t('恢复旧版文章草稿', 'Recover earlier article draft')}</Text>
        </Pressable>)}
      </ScrollView>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  layer: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(7,19,31,.36)' },
  sheet: { maxHeight: '92%', width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 18,
    paddingTop: 14, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 21, fontWeight: '700' },
  subtitle: { fontSize: 16, fontWeight: '600' },
  group: { marginTop: 16, marginBottom: 6, gap: 9 },
  formats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  format: { minWidth: 87, flexGrow: 1, flexBasis: 0, paddingHorizontal: 3, paddingVertical: 12, minHeight: 48,
    alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  legacy: { paddingVertical: 14, alignItems: 'center' },
});
