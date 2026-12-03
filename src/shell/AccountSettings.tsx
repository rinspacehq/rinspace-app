import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps, ReactNode } from 'react';
import { Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ReplyNotificationSettings } from '../inner/Notifications';
import { t, usePalette } from '../inner/ui';
import type { World } from './navigation';

export function AccountRow({ label, detail, icon, onPress, web, testID }: {
  label: string;
  detail?: string;
  icon: ComponentProps<typeof Feather>['name'];
  onPress: () => void;
  web?: boolean;
  testID?: string;
}) {
  const palette = usePalette();
  return <Pressable accessibilityRole="button" accessibilityHint={web ? t('打开网页', 'Opens a web page') : undefined}
    testID={testID} onPress={onPress} style={({ pressed }) => [
      styles.row, { backgroundColor: pressed ? palette.background : palette.surface, borderBottomColor: palette.line },
    ]}>
    <Feather name={icon} size={20} color={palette.accent} />
    <View style={styles.label}>
      <Text style={[styles.title, { color: palette.text }]}>{label}</Text>
      {detail && <Text style={{ color: palette.secondary }}>{detail}</Text>}
    </View>
    <Feather name={web ? 'external-link' : 'chevron-right'} size={17} color={palette.secondary} />
  </Pressable>;
}

export function AccountPage({ children, testID, refresh, loading = false }: {
  children: ReactNode; testID: string; refresh?: () => void; loading?: boolean;
}) {
  const palette = usePalette();
  return <SafeAreaView edges={['left', 'right', 'bottom']} style={[styles.screen, { backgroundColor: palette.background }]}>
    <ScrollView testID={testID} contentContainerStyle={styles.page}
      refreshControl={refresh ? <RefreshControl refreshing={loading} onRefresh={refresh} /> : undefined}>
      {children}
    </ScrollView>
  </SafeAreaView>;
}

export function AccountSettings({ world, token, openAbout, openWeb, openProfile }: {
  world: World;
  token?: string;
  openAbout: () => void;
  openWeb: (path: string) => void;
  openProfile: () => void;
}) {
  const palette = usePalette();
  return <AccountPage testID="rinspace-account-settings">
    {world === 'outer' && <AccountRow label={t('个人资料', 'Profile')} icon="user" onPress={openProfile} testID="rinspace-settings-profile" />}
    {world === 'inner' && token && <View style={[styles.notifications, { backgroundColor: palette.surface }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t('里世界通知', 'Inner-world notifications')}</Text>
      <ReplyNotificationSettings token={token} />
    </View>}
    <View style={styles.group}>
      <AccountRow label={t('手机系统设置', 'Phone settings')} detail={t('通知、权限和应用信息', 'Notifications, permissions and app info')}
        icon="smartphone" onPress={() => void Linking.openSettings().catch(() => Alert.alert(t('暂时无法打开系统设置', 'Couldn’t open phone settings')))} />
      <AccountRow label={t('关于 App', 'About the app')} detail={t('版本和更新', 'Version and updates')}
        icon="info" onPress={openAbout} testID="rinspace-settings-about" />
    </View>
    <View style={styles.group}>
      <AccountRow label={world === 'outer' ? t('账号与安全', 'Account and security') : t('网站账号设置', 'Web account settings')} web icon="shield"
        onPress={() => openWeb(world === 'inner' ? '/settings/preferences/appearance?world=inner' : '/settings')} />
    </View>
  </AccountPage>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingVertical: 18, paddingHorizontal: 14, gap: 14 },
  group: { borderRadius: 14, overflow: 'hidden' },
  notifications: { borderRadius: 14, padding: 15, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 58, paddingHorizontal: 14, paddingVertical: 10,
    gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  label: { flex: 1, gap: 3 },
  title: { fontSize: 16, fontWeight: '600' },
});
