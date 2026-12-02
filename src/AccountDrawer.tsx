import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentProps, ComponentRef } from 'react';
import {
  AccessibilityInfo, Alert, Animated, Easing, Image, Modal, Pressable, ScrollView, StatusBar,
  StyleSheet, Text, View, findNodeHandle, useWindowDimensions,
} from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { DrawerAccount } from './accountDrawerBridge';
import { drawerDismissal } from './shell/navigation';
import type { World } from './shell/navigation';

const labels = {
  zh: { title: '个人账户', web: '在网页打开里世界', signIn: '登录', app: '关于 App', update: '可用更新', recent: '最近阅读', close: '关闭', profile: '个人主页', bookmarks: '收藏', writing: '创作中心', wallet: '钱包', sponsor: '赞助芥子环', settings: '设置', signOut: '退出登录', confirmSignOut: '退出当前账户？', cancel: '取消' },
  en: { title: 'Your account', web: 'Open inner world on the web', signIn: 'Sign in', app: 'About the app', update: 'Update available', recent: 'Recently read', close: 'Close', profile: 'Profile', bookmarks: 'Bookmarks', writing: 'Creator center', wallet: 'Wallet', sponsor: 'Sponsor Rinspace', settings: 'Settings', signOut: 'Sign out', confirmSignOut: 'Sign out of this account?', cancel: 'Cancel' },
};

const light = { panel: '#f5f7fa', text: '#293a4d', secondary: '#526477', accent: '#295575', divider: '#d7e0e8', pressed: '#e4ebf2' };
const dark = { panel: '#0b1218', text: '#e6edf5', secondary: '#a5b5c5', accent: '#b3d3f2', divider: '#344352', pressed: '#263645' };

type DrawerScreen = 'profile' | 'bookmarks' | 'creator' | 'settings' | 'wallet' | 'sponsor' | 'scan';
export type DrawerAction = { type: 'close' | 'sign-out' | 'sign-in' | 'app-info' | 'recent' | DrawerScreen } | { type: 'navigate'; path: string };
type Guest = Pick<DrawerAccount, 'dark' | 'language'>;

type AppDrawer = { world: World; update?: string };

export function AccountDrawer({ account, app, side = 'right', onAction }: { side?: 'left' | 'right'; account: DrawerAccount | Guest; app?: AppDrawer; onAction: (action: DrawerAction) => void }) {
  const theme = account.dark ? dark : light;
  const copy = labels[account.language];
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(312, Math.round(width * 0.83));
  const insets = useSafeAreaInsets();
  const heading = useRef<ComponentRef<typeof Text>>(null);
  const progress = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const dragging = useRef(false);
  const reducedMotion = useRef(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then(reduced => {
      if (!active || closing.current || dragging.current) return;
      reducedMotion.current = reduced;
      Animated.timing(progress, {
        toValue: 1, duration: reduced ? 0 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }).start();
    });
    return () => { active = false; progress.stopAnimation(); };
  }, [progress]);

  const finish = useCallback((action: DrawerAction) => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(progress, {
      toValue: 0, duration: reducedMotion.current ? 0 : 170, easing: Easing.in(Easing.cubic), useNativeDriver: true,
    }).start(({ finished }) => { if (finished) onAction(action); });
  }, [onAction, progress]);

  const direction = side === 'left' ? -1 : 1;
  const swipe = usePanGesture({
    runOnJS: true,
    activeOffsetX: direction * 12,
    failOffsetY: [-16, 16],
    maxPointers: 1,
    hitSlop: side === 'left' ? { left: 0, width: panelWidth } : { right: 0, width: panelWidth },
    shouldCancelWhenOutside: false,
    onActivate: () => {
      if (closing.current) return;
      dragging.current = true;
      progress.stopAnimation();
    },
    onUpdate: ({ translationX }) => {
      if (!dragging.current || closing.current || reducedMotion.current) return;
      progress.setValue(Math.max(0, Math.min(1, 1 - translationX * direction / panelWidth)));
    },
    onDeactivate: ({ canceled, translationX, translationY, velocityX }) => {
      if (!dragging.current || closing.current) return;
      dragging.current = false;
      if (!canceled && drawerDismissal(translationX, translationY, velocityX / 1000, side, panelWidth)) {
        finish({ type: 'close' });
      } else {
        Animated.timing(progress, {
          toValue: 1, duration: reducedMotion.current ? 0 : 160, easing: Easing.out(Easing.cubic), useNativeDriver: true,
        }).start();
      }
    },
  });

  const signedIn = 'profilePath' in account ? account : undefined;
  const inner = Boolean(signedIn?.handle);
  const links: { label: string; path: string; screen?: DrawerScreen; icon: ComponentProps<typeof Feather>['name'] }[] = [];
  if (signedIn) {
    links.push({ label: copy.profile, path: signedIn.profilePath, screen: 'profile', icon: 'user' });
    if (inner) links.push({ label: copy.bookmarks, path: '/bookmarks?world=inner', screen: 'bookmarks', icon: 'bookmark' });
    else if (!app) links.push({ label: copy.wallet, path: '/wallet', icon: 'credit-card' });
    links.push({ label: copy.writing, path: '/creator', screen: 'creator', icon: 'edit-3' });
  }
  if (app) {
    links.unshift({ label: account.language === 'zh' ? '扫一扫' : 'Scan QR code', path: '/scan', screen: 'scan', icon: 'maximize' });
    links.push(
      { label: copy.wallet, path: '/wallet', screen: 'wallet', icon: 'credit-card' },
      { label: copy.sponsor, path: '/sponsor', screen: 'sponsor', icon: 'heart' },
    );
  }
  if (signedIn) links.push({ label: copy.settings, path: inner ? '/settings/preferences/appearance?world=inner' : '/settings', screen: 'settings', icon: 'settings' });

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
      <GestureHandlerRootView style={styles.fill}>
        <GestureDetector gesture={swipe}>
          <View style={[styles.overlay, side === 'left' && { alignItems: 'flex-start' }]}>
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
                transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [side === 'left' ? -panelWidth : panelWidth, 0] }) }],
              }]}
            >
              <View style={styles.topRow}>
                <Text ref={heading} accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{copy.title}</Text>
                <Pressable accessibilityRole="button" onPress={() => finish({ type: 'close' })} style={styles.close}>
                  <Text style={[styles.closeText, { color: theme.accent }]}>{copy.close}</Text>
                </Pressable>
              </View>
              <ScrollView>
                {signedIn && <Pressable accessibilityRole="button" accessibilityLabel={copy.profile}
                  onPress={() => finish(app ? { type: 'profile' } : { type: 'navigate', path: signedIn.profilePath })}
                  style={[styles.identity, { borderBottomColor: theme.divider }]}>
                  <View accessible={false} style={[styles.avatar, { backgroundColor: theme.pressed }]}>
                    {signedIn.avatar && !avatarFailed ? (
                      <Image source={{ uri: signedIn.avatar }} style={styles.avatarImage} onError={() => setAvatarFailed(true)} />
                    ) : (
                      <Text style={[styles.initial, { color: theme.accent }]}>{Array.from(signedIn.name)[0].toUpperCase()}</Text>
                    )}
                  </View>
                  <Text numberOfLines={2} style={[styles.name, { color: theme.text }]}>{signedIn.name}</Text>
                  {signedIn.handle ? <Text numberOfLines={1} style={[styles.handle, { color: theme.secondary }]}>@{signedIn.handle}</Text> : null}
                </Pressable>}
                <View style={styles.links}>
                  {!signedIn && <Pressable accessibilityRole="button" onPress={() => finish({ type: 'sign-in' })} style={styles.link}>
                    <Text style={[styles.linkText, { color: theme.accent }]}>{copy.signIn}</Text>
                  </Pressable>}
                  {links.map(link => (
                    <Pressable
                      accessibilityRole="button"
                      key={link.path}
                      testID={app && link.screen ? `rinspace-drawer-${link.screen}` : undefined}
                      onPress={() => finish(app && link.screen ? { type: link.screen } : { type: 'navigate', path: link.path })}
                      style={({ pressed }) => [styles.link, styles.linkRow, pressed && { backgroundColor: theme.pressed }]}
                    >
                      <Feather name={link.icon} size={20} color={theme.secondary} />
                      <Text style={[styles.linkText, styles.linkLabel, { color: theme.text }]}>{link.label}</Text>
                    </Pressable>
                  ))}
                  {app?.world === 'outer' && !signedIn && <Pressable accessibilityRole="button" testID="rinspace-drawer-creator"
                    onPress={() => finish({ type: 'creator' })} style={[styles.link, styles.linkRow]}>
                    <Feather name="edit-3" size={20} color={theme.secondary} />
                    <Text style={[styles.linkText, { color: theme.text }]}>{copy.writing}</Text>
                  </Pressable>}
                  {app?.world === 'inner' && <Pressable accessibilityRole="button"
                    onPress={() => finish({ type: 'navigate', path: '/explore?world=inner' })} style={styles.link}>
                    <Text style={[styles.linkText, { color: theme.text }]}>{copy.web}</Text>
                  </Pressable>}
                  {app?.world === 'outer' && <Pressable accessibilityRole="button" onPress={() => finish({ type: 'recent' })} style={[styles.link, styles.linkRow]}>
                    <Feather name="clock" size={20} color={theme.secondary} />
                    <Text style={[styles.linkText, { color: theme.text }]}>{copy.recent}</Text>
                  </Pressable>}
                  {app && !signedIn && <Pressable accessibilityRole="button" testID="rinspace-drawer-settings" onPress={() => finish({ type: 'settings' })} style={[styles.link, styles.linkRow]}>
                    <Feather name="settings" size={20} color={theme.secondary} />
                    <Text style={[styles.linkText, { color: theme.text }]}>{copy.settings}</Text>
                  </Pressable>}
                  {app && <Pressable accessibilityRole="button" onPress={() => finish({ type: 'app-info' })} style={[styles.link, styles.linkRow]}>
                    <Feather name="info" size={20} color={theme.secondary} />
                    <View style={styles.linkLabel}>
                      <Text style={[styles.linkText, { color: theme.text }]}>{copy.app}</Text>
                      {app.update && <Text style={{ color: theme.accent, marginTop: 3 }}>{copy.update} {app.update}</Text>}
                    </View>
                  </Pressable>}
                </View>
                {signedIn && <View style={[styles.footer, { borderTopColor: theme.divider }]}>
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
                </View>}
              </ScrollView>
            </Animated.View>
          </View>
        </GestureDetector>
      </GestureHandlerRootView>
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
  linkRow: { flexDirection: 'row', justifyContent: 'flex-start', alignItems: 'center', gap: 13 },
  linkLabel: { flex: 1 },
  linkText: { fontSize: 17, fontWeight: '600' },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, marginHorizontal: 22 },
});
