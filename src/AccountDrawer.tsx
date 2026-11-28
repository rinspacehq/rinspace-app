import { useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import {
  AccessibilityInfo, Alert, Animated, Easing, Image, Modal, Pressable, ScrollView, StatusBar,
  StyleSheet, Text, View, findNodeHandle, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { DrawerAccount } from './accountDrawerBridge';

const labels = {
  zh: { title: '个人账户', close: '关闭', profile: '个人主页', bookmarks: '收藏', writing: '创作中心', wallet: '钱包', settings: '设置', signOut: '退出登录', confirmSignOut: '退出当前账户？', cancel: '取消' },
  en: { title: 'Your account', close: 'Close', profile: 'Profile', bookmarks: 'Bookmarks', writing: 'Creator center', wallet: 'Wallet', settings: 'Settings', signOut: 'Sign out', confirmSignOut: 'Sign out of this account?', cancel: 'Cancel' },
};

const light = { panel: '#f5f7fa', text: '#293a4d', secondary: '#526477', accent: '#295575', divider: '#d7e0e8', pressed: '#e4ebf2' };
const dark = { panel: '#0b1218', text: '#e6edf5', secondary: '#a5b5c5', accent: '#b3d3f2', divider: '#344352', pressed: '#263645' };

export type DrawerAction = { type: 'close' } | { type: 'sign-out' } | { type: 'navigate'; path: string };

export function AccountDrawer({ account, onAction }: { account: DrawerAccount; onAction: (action: DrawerAction) => void }) {
  const theme = account.dark ? dark : light;
  const copy = labels[account.language];
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(312, Math.round(width * 0.83));
  const insets = useSafeAreaInsets();
  const heading = useRef<ComponentRef<typeof Text>>(null);
  const progress = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const reducedMotion = useRef(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then(reduced => {
      if (!active || closing.current) return;
      reducedMotion.current = reduced;
      Animated.timing(progress, {
        toValue: 1, duration: reduced ? 0 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }).start();
    });
    return () => { active = false; progress.stopAnimation(); };
  }, [progress]);

  function finish(action: DrawerAction) {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(progress, {
      toValue: 0, duration: reducedMotion.current ? 0 : 170, easing: Easing.in(Easing.cubic), useNativeDriver: true,
    }).start(({ finished }) => { if (finished) onAction(action); });
  }

  const inner = Boolean(account.handle);
  const links = [
    { label: copy.profile, path: account.profilePath },
    inner ? { label: copy.bookmarks, path: '/bookmarks?world=inner' } : { label: copy.wallet, path: '/wallet' },
    { label: copy.writing, path: '/creator' },
    { label: copy.settings, path: inner ? '/settings/preferences/appearance?world=inner' : '/settings' },
  ];

  return (
    <Modal
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => finish({ type: 'close' })}
      onShow={() => {
        const target = findNodeHandle(heading.current);
        if (target != null) AccessibilityInfo.setAccessibilityFocus(target);
      }}
    >
      <StatusBar barStyle={account.dark ? 'light-content' : 'dark-content'} />
      <View style={styles.overlay}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: progress }]}>
          <Pressable accessible={false} style={styles.fill} onPress={() => finish({ type: 'close' })} />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          onAccessibilityEscape={() => finish({ type: 'close' })}
          style={[styles.panel, {
            width: panelWidth,
            backgroundColor: theme.panel,
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [panelWidth, 0] }) }],
          }]}
        >
          <View style={styles.topRow}>
            <Text ref={heading} accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{copy.title}</Text>
            <Pressable accessibilityRole="button" onPress={() => finish({ type: 'close' })} style={styles.close}>
              <Text style={[styles.closeText, { color: theme.accent }]}>{copy.close}</Text>
            </Pressable>
          </View>
          <ScrollView>
            <View style={[styles.identity, { borderBottomColor: theme.divider }]}>
              <View accessible={false} style={[styles.avatar, { backgroundColor: theme.pressed }]}>
                {account.avatar && !avatarFailed ? (
                  <Image source={{ uri: account.avatar }} style={styles.avatarImage} onError={() => setAvatarFailed(true)} />
                ) : (
                  <Text style={[styles.initial, { color: theme.accent }]}>{Array.from(account.name)[0].toUpperCase()}</Text>
                )}
              </View>
              <Text numberOfLines={2} style={[styles.name, { color: theme.text }]}>{account.name}</Text>
              {account.handle ? <Text numberOfLines={1} style={[styles.handle, { color: theme.secondary }]}>@{account.handle}</Text> : null}
            </View>
            <View style={styles.links}>
              {links.map(link => (
                <Pressable
                  accessibilityRole="link"
                  key={link.path}
                  onPress={() => finish({ type: 'navigate', path: link.path })}
                  style={({ pressed }) => [styles.link, pressed && { backgroundColor: theme.pressed }]}
                >
                  <Text style={[styles.linkText, { color: theme.text }]}>{link.label}</Text>
                </Pressable>
              ))}
            </View>
            <View style={[styles.footer, { borderTopColor: theme.divider }]}>
              <Pressable
                accessibilityRole="button"
                onPress={() => Alert.alert(copy.confirmSignOut, undefined, [
                  { text: copy.cancel, style: 'cancel' },
                  { text: copy.signOut, style: 'destructive', onPress: () => finish({ type: 'sign-out' }) },
                ])}
                style={styles.link}
              >
                <Text style={[styles.closeText, { color: theme.secondary }]}>{copy.signOut}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'flex-end' },
  fill: { flex: 1 },
  scrim: { backgroundColor: '#0a152566' },
  panel: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 22, paddingRight: 12, paddingTop: 8 },
  title: { flexShrink: 1, fontSize: 17, fontWeight: '700' },
  close: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 10 },
  closeText: { fontSize: 15, fontWeight: '500' },
  identity: { marginHorizontal: 22, paddingTop: 17, paddingBottom: 20, borderBottomWidth: StyleSheet.hairlineWidth },
  avatar: { width: 56, height: 56, borderRadius: 28, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: '100%', height: '100%' },
  initial: { fontSize: 23, fontWeight: '600' },
  name: { marginTop: 12, fontSize: 22, fontWeight: '700' },
  handle: { marginTop: 3, fontSize: 14 },
  links: { paddingVertical: 10, paddingHorizontal: 10 },
  link: { minHeight: 50, paddingHorizontal: 12, paddingVertical: 10, justifyContent: 'center', borderRadius: 8 },
  linkText: { fontSize: 17, fontWeight: '600' },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, marginHorizontal: 22 },
});
