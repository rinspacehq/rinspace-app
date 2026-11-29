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
import type { RootTab, World } from './navigation';

type Icon = ComponentProps<typeof Feather>['name'];
const tabs: { key: RootTab; icon: Icon; label: string }[] = [
  { key: 'home', icon: 'home', label: t('首页', 'Home') },
  { key: 'search', icon: 'search', label: t('搜索', 'Search') },
  { key: 'notifications', icon: 'bell', label: t('通知', 'Notifications') },
];

export function RootFrame({ children, world, tab, drawerOpen, openDrawer, select, flip, compose, composeBusy }: {
  children: ReactNode;
  world: World;
  tab: RootTab;
  drawerOpen: boolean;
  openDrawer: () => void;
  select: (tab: RootTab) => void;
  flip: () => void;
  compose: () => void;
  composeBusy?: boolean;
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
  const actionLabel = world === 'inner' ? t('发推文', 'New post') : t('写文章', 'Write article');
  const flipLabel = world === 'inner' ? t('翻到表世界', 'Flip to the outer world') : t('翻到里世界', 'Flip to the inner world');
  const destination = world === 'inner' ? t('表世界', 'Outer world') : t('里世界', 'Inner world');
  const action = (floating: boolean) => <Pressable accessibilityRole="button" accessibilityLabel={actionLabel}
    disabled={composeBusy} testID="rinspace-root-compose"
    onPress={() => { Keyboard.dismiss(); compose(); }}
    style={({ pressed }) => [styles.compose, floating ? styles.floatingCompose : styles.railCompose, {
      backgroundColor: palette.accent, opacity: pressed || composeBusy ? 0.64 : 1,
    }]}>
    <Feather name={world === 'inner' ? 'feather' : 'edit-3'} size={22} color={palette.onAccent} />
  </Pressable>;

  const bar = <View testID={wide ? 'rinspace-navigation-rail' : 'rinspace-bottom-bar'}
    style={[wide ? styles.rail : styles.bottom, { borderColor: palette.line, backgroundColor: palette.surface }]}>
    <View accessibilityRole="tablist" style={wide ? styles.railTabs : styles.barTabs}>
      {tabs.map(item => {
        const selected = tab === item.key;
        const color = selected ? palette.accent : palette.secondary;
        return <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={item.label}
          testID={`rinspace-tab-${item.key}`} style={({ pressed }) => [
            styles.tabItem, wide && styles.railItem, { backgroundColor: pressed ? palette.background : 'transparent' },
          ]} onPress={() => { Keyboard.dismiss(); select(item.key); }}>
          <View style={[styles.tabIcon, selected && { backgroundColor: palette.background }]}>
            <Feather name={item.icon} size={20} color={color} />
          </View>
          <Text numberOfLines={1} style={{ color, fontSize: 11, fontWeight: selected ? '700' : '500' }}>{item.label}</Text>
        </Pressable>;
      })}
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={flipLabel} testID="rinspace-world-switch"
      style={({ pressed }) => [styles.tabItem, wide ? styles.railFlip : styles.flip, {
        borderColor: palette.line, backgroundColor: pressed ? palette.background : 'transparent',
      }]} onPress={() => { Keyboard.dismiss(); flip(); }}>
      <View style={styles.tabIcon}><Feather name="layers" size={20} color={palette.accent} /></View>
      <Text numberOfLines={1} style={{ color: palette.accent, fontSize: 11, fontWeight: '600' }}>{destination}</Text>
    </Pressable>
    {wide && action(false)}
  </View>;

  return <SafeAreaView edges={['top', 'right', 'left', 'bottom']} style={[styles.safe, {
    backgroundColor: palette.surface, flexDirection: wide ? 'row' : 'column',
  }]}>
    {wide && bar}
    <View style={[styles.content, { backgroundColor: palette.background }]} {...swipe.panHandlers}>
      {children}
      {!wide && tab === 'home' && action(true)}
    </View>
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

export function PageHeader({ leading, title, children }: { leading: ReactNode; title: string; children?: ReactNode }) {
  const palette = usePalette();
  return <View style={[styles.header, { borderColor: palette.line, backgroundColor: palette.surface }]}>
    {leading}
    <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]} numberOfLines={1}>{title}</Text>
    {children}
  </View>;
}

export function FeedPicker<T extends string>({ value, options, select }: {
  value: T; options: { key: T; text: string }[]; select: (item: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const palette = usePalette();
  const { top, right } = useSafeAreaInsets();
  const current = options.find(option => option.key === value)?.text;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={t(`切换列表，当前${current}`, `Change feed, current: ${current}`)}
      accessibilityState={{ expanded: open }} testID="rinspace-feed-picker"
      style={styles.picker} onPress={() => setOpen(true)}>
      <Text numberOfLines={1} style={{ color: palette.accent, fontWeight: '600', flexShrink: 1 }}>{current}</Text>
      <Feather name="chevron-down" color={palette.accent} size={16} />
    </Pressable>
    <Modal transparent statusBarTranslucent navigationBarTranslucent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessible={false} />
        <View accessibilityViewIsModal style={[styles.menu, { top: top + 52, right: right + 12, backgroundColor: palette.surface, borderColor: palette.line }]}>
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
  barTabs: { flex: 3, flexDirection: 'row' },
  rail: { width: 88, borderRightWidth: StyleSheet.hairlineWidth, gap: 8, paddingVertical: 12 },
  railTabs: { gap: 8 },
  railItem: { flex: 0 },
  tabItem: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 1, paddingHorizontal: 3 },
  tabIcon: { minWidth: 40, height: 27, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  flip: { borderLeftWidth: StyleSheet.hairlineWidth },
  railFlip: { flex: 0, marginTop: 'auto', borderTopWidth: StyleSheet.hairlineWidth },
  compose: { width: 53, height: 53, borderRadius: 27, justifyContent: 'center', alignItems: 'center', elevation: 3 },
  floatingCompose: { position: 'absolute', right: 16, bottom: 13 },
  railCompose: { alignSelf: 'center', marginVertical: 6 },
  header: { minHeight: 54, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flex: 1, fontSize: 20, fontWeight: '700' },
  account: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 34, height: 34, borderRadius: 17 },
  picker: { flexDirection: 'row', minHeight: 44, maxWidth: '47%', alignItems: 'center', gap: 4, paddingHorizontal: 5 },
  overlay: { flex: 1, backgroundColor: '#0a152524' },
  menu: { position: 'absolute', width: 204, maxWidth: '85%', borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', elevation: 4 },
  option: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, minHeight: 49 },
});
