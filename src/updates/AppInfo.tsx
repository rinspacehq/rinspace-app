import { useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Action, t, usePalette } from '../inner/ui';
import { androidDownloadPage, releasePage } from './releases';
import type { useUpdates } from './useUpdates';

export function AppInfo({ updates }: { updates: ReturnType<typeof useUpdates> }) {
  const palette = usePalette();
  const [failedLink, setFailedLink] = useState(false);
  const { available, state, checked, enabled, version, versionCode } = updates;
  const current = state === 'current' ? t('已是最新版本', 'You’re on the latest version') :
    state === 'error' ? t('检查失败，请检查网络后重试', 'Couldn’t check. Check your connection and try again.') : undefined;

  function open(url: string) {
    setFailedLink(false);
    void Linking.openURL(url).catch(() => setFailedLink(true));
  }

  return <ScrollView style={{ backgroundColor: palette.background }} contentContainerStyle={styles.page}>
    <View style={styles.identity}>
      <Image source={require('../../assets/icon.png')} style={styles.logo} />
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t('芥子环', 'Rinspace')}</Text>
      {version ? <Text style={{ color: palette.secondary }}>{t('当前版本', 'Installed version')} {version}
        {enabled ? ` (${versionCode})` : ''}</Text> : null}
    </View>
    {enabled && <View style={[styles.update, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      {available && <>
        <Text accessibilityRole="header" style={[styles.next, { color: palette.text }]}>{t('可用更新', 'Update available')} {available.version}</Text>
        <Text style={{ color: palette.secondary }}>{(available.size / 1_048_576).toFixed(1)} MB · Android APK</Text>
        <Action label={t('下载 APK', 'Download APK')} onPress={() => open(available.download)} />
        <Text style={{ color: palette.secondary }}>{t('下载后打开 APK，按 Android 提示安装。', 'Open the downloaded APK and follow the Android installation prompts.')}</Text>
      </>}
      <Action label={state === 'checking' ? t('正在检查…', 'Checking…') : t('检查更新', 'Check for updates')}
        onPress={() => void updates.check(true)} disabled={state === 'checking'} />
      {current && <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>{current}</Text>}
      {checked && <Text style={{ color: palette.secondary }}>{t('上次检查', 'Last checked')} {new Date(checked).toLocaleString()}</Text>}
    </View>}
    {failedLink && <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>{t('暂时无法打开下载，请重试', 'Couldn’t open the download. Try again.')}</Text>}
    <Text accessibilityRole="link" onPress={() => open(androidDownloadPage)}
      style={{ padding: 12, color: palette.accent }}>{t('芥子环官方下载页', 'Rinspace download page')}</Text>
    <Text accessibilityRole="link" onPress={() => open(available?.details ?? releasePage)}
      style={{ padding: 12, color: palette.accent }}>{t('GitHub 版本记录', 'GitHub releases')}</Text>
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { alignSelf: 'center', width: '100%', maxWidth: 500, padding: 16, gap: 16 },
  identity: { alignItems: 'center', gap: 8, paddingVertical: 24 },
  logo: { width: 64, height: 64, borderRadius: 18 },
  title: { fontSize: 25, fontWeight: '700' },
  next: { fontSize: 19, fontWeight: '700' },
  update: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, gap: 10, padding: 16 },
});
