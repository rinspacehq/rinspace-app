import Feather from '@expo/vector-icons/Feather';
import { useIsFocused } from '@react-navigation/native';
import { useMemo, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import {
  Image, Keyboard, Modal, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { t, usePalette } from '../inner/ui';
import { drawerSwipe, usesRail } from './navigation';
import type { RootTab } from './navigation';

type Icon = ComponentProps<typeof Feather>['name'];
const tabs: { key: RootTab | 'publish'; icon: Icon; label: string }[] = [
  { key: 'home', icon: 'home', label: t('首页', 'Home') },
  { key: 'publish', icon: 'edit-3', label: t('发布', 'Publish') },
  { key: 'search', icon: 'search', label: t('搜索', 'Search') },
  { key: 'notifications', icon: 'bell', label: t('通知', 'Notifications') },
];

export function RootFrame({ children, tab, drawerOpen, openDrawer, select, homeHint, publish, publishBusy, notificationCount }: {
  children: ReactNode;
  tab: RootTab;
  drawerOpen: boolean;
  openDrawer: () => void;
  select: (tab: RootTab) => void;
  homeHint?: string;
  publish: () => void;
  publishBusy?: boolean;
  notificationCount?: number;
}) {
  const palette = usePalette();
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  const wide = usesRail(width);
  const swipe = useMemo(() => {
    let start: { x: number; y: number } | undefined;
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: event => {
        const { touches, pageX, pageY } = event.nativeEvent;
        // PanResponder sets its x0 when it is granted the gesture.
        start = touches.length === 1 ? { x: pageX, y: pageY } : undefined;
        return false;
      },
      onMoveShouldSetPanResponderCapture: (event, gesture) => focused && !drawerOpen && !wide
        && event.nativeEvent.touches.length === 1 && start !== undefined
        && drawerSwipe({ ...gesture, x0: start.x }, width, 'start'),
      onPanResponderRelease: (event, gesture) => {
        if (focused && !drawerOpen && start && drawerSwipe({
          x0: start.x, dx: event.nativeEvent.pageX - start.x, dy: event.nativeEvent.pageY - start.y, vx: gesture.vx,
        }, width, 'finish')) openDrawer();
        start = undefined;
      },
      onPanResponderTerminate: () => { start = undefined; },
    });
  }, [drawerOpen, focused, openDrawer, wide, width]);
  const bar = <NavigationBar wide={wide} tab={tab} select={select} homeHint={homeHint} publish={publish} publishBusy={publishBusy} notificationCount={notificationCount} />;

  return <SafeAreaView edges={['top', 'right', 'left', 'bottom']} style={[styles.safe, {
    backgroundColor: palette.surface, flexDirection: wide ? 'row' : 'column',
  }]}>
    {wide && bar}
    <View style={[styles.content, { backgroundColor: palette.background }]} {...swipe.panHandlers}>
      {children}
    </View>
    {!wide && bar}
  </SafeAreaView>;
}

function NavigationBar({ wide, tab, select, homeHint, publish, publishBusy, notificationCount }: {
  wide: boolean; tab?: RootTab; select: (tab: RootTab) => void; homeHint?: string; publish: () => void; publishBusy?: boolean; notificationCount?: number;
}) {
  const palette = usePalette();
  return <View testID={wide ? 'rinspace-navigation-rail' : 'rinspace-bottom-bar'}
    style={[wide ? styles.rail : styles.bottom, { borderColor: palette.line, backgroundColor: palette.surface }]}>
    <View accessibilityRole="tablist" style={wide ? styles.railTabs : styles.barTabs}>
      {tabs.map(item => {
        const selected = tab === item.key;
        const color = selected ? palette.accent : palette.secondary;
        const publishing = item.key === 'publish';
        const disabled = publishing && Boolean(publishBusy);
        const unread = item.key === 'notifications' ? notificationCount ?? 0 : 0;
        return <Pressable key={item.key} accessibilityRole={publishing ? 'button' : 'tab'}
          disabled={disabled} accessibilityState={publishing ? { disabled } : { selected }} accessibilityLabel={unread ? t(`通知，${unread} 条未读`, `Notifications, ${unread} unread`) : item.label}
          accessibilityHint={item.key === 'home' ? homeHint : undefined}
          testID={`rinspace-tab-${item.key}`} style={({ pressed }) => [
            styles.tabItem, wide && styles.railItem, { backgroundColor: pressed ? palette.background : 'transparent', opacity: disabled ? 0.55 : 1 },
          ]} onPress={() => {
            Keyboard.dismiss();
            if (item.key === 'publish') publish();
            else select(item.key);
          }}>
          <View style={[styles.tabIcon, selected && { backgroundColor: palette.background }]}>
            <Feather name={item.icon} size={20} color={color} />
            {unread > 0 && <View testID="rinspace-inbox-badge" pointerEvents="none"
              style={[styles.unreadBadge, { backgroundColor: palette.accent, borderColor: palette.surface }]}>
              <Text style={{ color: palette.onAccent, fontSize: 10, fontWeight: '700' }}>{unread >= 100 ? '99+' : unread}</Text>
            </View>}
          </View>
          <Text numberOfLines={1} style={{ color, fontSize: 11, fontWeight: selected ? '700' : '500' }}>{item.label}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

export function DetailFrame({ children, select, publish, publishBusy }: {
  children: ReactNode; select: (tab: RootTab) => void; publish: () => void; publishBusy?: boolean;
}) {
  const { width } = useWindowDimensions();
  const wide = usesRail(width);
  const bar = <NavigationBar wide={wide} select={select} publish={publish} publishBusy={publishBusy} />;
  return <SafeAreaView edges={['left', 'right', 'bottom']} style={[styles.safe, { flexDirection: wide ? 'row' : 'column' }]}>
    {wide && bar}
    <View style={styles.content}>{children}</View>
    {!wide && bar}
  </SafeAreaView>;
}

export function Pane({ active, children }: { active: boolean; children: ReactNode }) {
  return <View style={[styles.pane, !active && styles.inactive]} pointerEvents={active ? 'auto' : 'none'}
    importantForAccessibility={active ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!active}>
    {children}
  </View>;
}

export function AccountTrigger({ avatar, open }: { avatar?: string; open: () => void }) {
  const palette = usePalette();
  return <Pressable accessibilityRole="button" accessibilityLabel={t('个人账户', 'Your account')}
    testID="rinspace-account-trigger" onPress={open}
    style={({ pressed }) => [styles.account, { backgroundColor: palette.background, opacity: pressed ? 0.6 : 1 }]}>
    {avatar ? <Image source={{ uri: avatar }} style={styles.avatar} /> : <Feather name="menu" color={palette.text} size={21} />}
  </Pressable>;
}

export function PageHeader({ leading, title, children }: { leading?: ReactNode; title?: string; children?: ReactNode }) {
  const palette = usePalette();
  return <View style={[styles.header, { borderColor: palette.line, backgroundColor: palette.surface }]}>
    {leading}
    {title ? <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]} numberOfLines={1}>{title}</Text> : <View style={styles.content} />}
    {children}
  </View>;
}

export function FeedPicker<T extends string>({ value, options, select, align = 'right', testID = 'rinspace-feed-picker' }: {
  value: T; options: { key: T; text: string }[]; select: (item: T) => void; align?: 'left' | 'right'; testID?: string;
}) {
  const [open, setOpen] = useState(false);
  const palette = usePalette();
  const { top, left, right } = useSafeAreaInsets();
  const current = options.find(option => option.key === value)?.text;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={t(`切换列表，当前${current}`, `Change feed, current: ${current}`)}
      accessibilityState={{ expanded: open }} testID={testID}
      style={styles.picker} onPress={() => setOpen(true)}>
      <Text numberOfLines={1} style={{ color: palette.accent, fontWeight: '600', flexShrink: 1 }}>{current}</Text>
      <Feather name="chevron-down" color={palette.accent} size={16} />
    </Pressable>
    <Modal transparent statusBarTranslucent navigationBarTranslucent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessible={false} />
        <View accessibilityViewIsModal style={[styles.menu, { top: top + 52, backgroundColor: palette.surface, borderColor: palette.line },
          align === 'left' ? { left: left + 12 } : { right: right + 12 }]}>
          {options.map(option => <Pressable key={option.key} accessibilityRole="menuitem" accessibilityState={{ selected: value === option.key }}
            style={({ pressed }) => [styles.option, { backgroundColor: pressed || value === option.key ? palette.background : palette.surface }]}
            onPress={() => { setOpen(false); select(option.key); }}>
            <Text style={{ color: palette.text, flex: 1, fontSize: 16 }}>{option.text}</Text>
            {value === option.key && <Feather name="check" size={18} color={palette.accent} />}
          </Pressable>)}
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { flex: 1 },
  pane: { ...StyleSheet.absoluteFill, flex: 1 },
  inactive: { opacity: 0 },
  bottom: { minHeight: 55, flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  barTabs: { flex: 1, flexDirection: 'row' },
  rail: { width: 88, borderRightWidth: StyleSheet.hairlineWidth, gap: 8, paddingVertical: 12 },
  railTabs: { gap: 8 },
  railItem: { flex: 0 },
  tabItem: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 1, paddingHorizontal: 3 },
  tabIcon: { minWidth: 40, height: 27, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  header: { minHeight: 54, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flex: 1, fontSize: 20, fontWeight: '700' },
  unreadBadge: { position: 'absolute', top: -2, end: -5, paddingHorizontal: 4, minWidth: 15, minHeight: 15,
    alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1 },
  account: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 34, height: 34, borderRadius: 17 },
  picker: { flexDirection: 'row', minHeight: 44, maxWidth: '47%', alignItems: 'center', gap: 4, paddingHorizontal: 5 },
  overlay: { flex: 1, backgroundColor: '#0a152524' },
  menu: { position: 'absolute', width: 204, maxWidth: '85%', borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', elevation: 4 },
  option: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, minHeight: 49 },
});
