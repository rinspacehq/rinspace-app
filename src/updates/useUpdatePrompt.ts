import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Platform } from 'react-native';

import { t } from '../inner/ui';
import { shouldPromptForUpdate } from './releases';
import type { AndroidUpdate } from './releases';

const skipKey = '@rinspace/android-update-skipped/v1';

export function useUpdatePrompt(update: AndroidUpdate | undefined, atHome: boolean) {
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const prompted = useRef(new Set<number>());
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android' || !atHome || !foreground || !update || prompted.current.has(update.versionCode)) return;
    let active = true;
    void AsyncStorage.getItem(skipKey).catch(() => null).then(skipped => {
      if (!active || AppState.currentState !== 'active' ||
          prompted.current.has(update.versionCode) || !shouldPromptForUpdate(update.versionCode, skipped)) return;

      prompted.current.add(update.versionCode);
      Alert.alert(t('芥子环有新版本', 'Rinspace update available'),
        t(`版本 ${update.version} 已发布。下载安装包后，按 Android 提示安装。`,
          `Version ${update.version} is available. Download the APK and follow the Android installation prompts.`), [
          { text: t('稍后', 'Later'), style: 'cancel' },
          { text: t('跳过此版本', 'Skip this version'), onPress: () => {
            void AsyncStorage.setItem(skipKey, String(update.versionCode)).catch(() => undefined);
          } },
          { text: t('下载更新', 'Download update'), onPress: () => {
            void Linking.openURL(update.download).catch(() => Alert.alert(
              t('暂时无法打开下载', 'Couldn’t open the download'),
              t('你可以在「关于 App」里重试。', 'You can retry from About the app.'),
            ));
          } },
        ], { cancelable: true });
    });
    return () => { active = false; };
  }, [atHome, foreground, update]);
}
