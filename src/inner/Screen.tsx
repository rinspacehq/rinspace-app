import Feather from '@expo/vector-icons/Feather';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountDrawer } from '../AccountDrawer';
import type { DrawerAction } from '../AccountDrawer';
import { startUrl } from '../navigation';
import type { Feed, Status } from './api';
import { secureUrl } from './api';
import type { InnerSession } from './auth';
import type { ReplyTarget } from './Compose';
import { FeedTabs, Timeline } from './Timeline';
import { Action, IconButton, isChinese, t, usePalette } from './ui';

export type Routes = {
  Inner: undefined;
  Thread: { id: string };
  Compose: { reply?: ReplyTarget };
  Web: { url: string };
  Photo: { url: string; description?: string };
};

export type StackNav = NativeStackScreenProps<Routes, 'Inner'>['navigation'];

const loggedOutTabs: { key: Feed; text: string }[] = [
  { key: 'trending', text: t('当前热门', 'Trending') },
  { key: 'live', text: t('实时动态', 'Live feed') },
];
const loggedInTabs: { key: Feed; text: string }[] = [
  { key: 'following', text: t('关注', 'Following') },
  ...loggedOutTabs,
];

export function signIn(auth: InnerSession, after?: () => void) {
  void auth.signIn().then(ok => { if (ok) after?.(); });
}

export function openComposer(navigation: StackNav, auth: InnerSession, status?: Status) {
  const reply = status && { id: status.id, acct: status.account.acct, visibility: status.visibility };
  const open = () => navigation.push('Compose', { reply });
  if (auth.session) open();
  else signIn(auth, open);
}

export function InnerScreen({ navigation, auth, onLink, posted }: {
  navigation: StackNav;
  auth: InnerSession;
  onLink: (url: string) => void;
  posted?: Status;
}) {
  const palette = usePalette();
  const [selection, setSelection] = useState<Feed>();
  const [accountOpen, setAccountOpen] = useState(false);
  const account = auth.session?.account;
  const avatar = secureUrl(account?.avatar_static);
  const selected = selection === 'following' && !account ? 'trending' : selection ?? (account ? 'following' : 'trending');

  function web(url: string) {
    navigation.push('Web', { url });
  }

  function showMore() {
    Alert.alert(t('里世界', 'Inner world'), undefined, [
      { text: t('关于芥子环', 'About Rinspace'), onPress: () => web('/about?world=inner') },
      { text: t('在网页打开里世界', 'Open inner world on the web'), onPress: () => web(startUrl) },
      { text: t('取消', 'Cancel'), style: 'cancel' },
    ]);
  }

  function drawerAction(action: DrawerAction) {
    setAccountOpen(false);
    if (action.type === 'navigate') web(action.path);
    if (action.type === 'sign-out') void auth.signOut();
  }

  return (
    <SafeAreaView style={[styles.page, { backgroundColor: palette.background }]}>
      <View style={[styles.header, { borderBottomColor: palette.line }]}>
        <View style={styles.brand}>
          <Image source={require('../../assets/icon.png')} style={styles.logo} />
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]} numberOfLines={1}>{t('芥子环', 'Rinspace')}</Text>
        </View>
        <View style={styles.headerActions}>
          <IconButton name="search" filled label={t('搜索', 'Search')} onPress={() => web('/search?world=inner')} />
          <IconButton name="more-horizontal" label={t('更多', 'More')} onPress={showMore} />
          {account ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('个人账户', 'Your account')} hitSlop={4}
              onPress={() => setAccountOpen(true)} style={[styles.avatar, { borderColor: palette.line, backgroundColor: palette.surface }]}>
              {avatar ? <Image source={{ uri: avatar }} style={styles.avatarImage} /> : <Feather name="user" size={18} color={palette.text} />}
            </Pressable>
          ) : <IconButton name="user" label={t('登录', 'Sign in')} disabled={Boolean(auth.busy)} onPress={() => signIn(auth)} />}
        </View>
      </View>
      <FeedTabs tabs={account ? loggedInTabs : loggedOutTabs} selected={selected} onSelect={setSelection} />
      {selected === 'trending' && (
        <View style={[styles.exploreTabs, { borderBottomColor: palette.line }]}>
          <View accessibilityRole="tab" accessibilityState={{ selected: true }} style={styles.exploreTab}>
            <Text style={{ color: palette.accent, fontWeight: '600' }}>{t('推文', 'Posts')}</Text>
          </View>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: false }} style={styles.exploreTab}
            onPress={() => web('/explore/tags?world=inner')}>
            <Text style={{ color: palette.secondary }}>{t('话题', 'Topics')}</Text>
          </Pressable>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: false }} style={styles.exploreTab}
            onPress={() => web('/explore/links?world=inner')}>
            <Text style={{ color: palette.secondary }}>{t('新闻', 'News')}</Text>
          </Pressable>
        </View>
      )}
      {auth.error && (
        <View style={[styles.accountError, { borderBottomColor: palette.line }]}>
          <Text style={{ color: palette.secondary, flex: 1 }} accessibilityLiveRegion="polite">
            {t('账户暂时无法连接', 'Couldn’t connect to your account')}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => {
            if (auth.error === 'login') signIn(auth);
            else if (auth.error === 'logout') void auth.signOut();
            else void auth.restore();
          }}>
            <Text style={{ color: palette.accent }}>{t('重试', 'Retry')}</Text>
          </Pressable>
        </View>
      )}
      <View style={styles.feeds}>
        {(account ? loggedInTabs : loggedOutTabs).map(({ key }) => (
          <Timeline key={key === 'following' ? account?.id : key} feed={key} active={key === selected}
            token={key === 'following' ? auth.session?.token : undefined}
            onOpen={id => navigation.push('Thread', { id })}
            onReply={status => openComposer(navigation, auth, status)}
            onLink={onLink}
            onPhoto={(url, description) => navigation.push('Photo', { url, description })}
            posted={posted}
            reauthenticate={() => signIn(auth)} />
        ))}
      </View>
      <View style={[styles.toolbar, { borderTopColor: palette.line, backgroundColor: palette.background }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('翻到表世界', 'Flip to the outer world')} style={styles.world} onPress={() => web('/')}>
          <Feather name="layers" size={18} color={palette.text} />
          <Text style={{ color: palette.text, fontWeight: '600' }}>{t('表世界', 'Outer world')}</Text>
        </Pressable>
        <Action label={auth.busy === 'login' ? t('正在登录…', 'Signing in…') : t('发推文', 'New post')}
          disabled={Boolean(auth.busy)} onPress={() => openComposer(navigation, auth)} />
      </View>
      {accountOpen && account && <AccountDrawer account={{
        name: account.display_name || account.acct,
        handle: account.username,
        avatar,
        profilePath: `/@${encodeURIComponent(account.username)}?world=inner`,
        language: isChinese ? 'zh' : 'en',
        dark: palette.dark,
      }} onAction={drawerAction} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  header: { minHeight: 54, paddingHorizontal: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  title: { fontSize: 21, fontWeight: '700', flexShrink: 1 },
  logo: { width: 31, height: 31, borderRadius: 16 },
  headerActions: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  avatar: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: '100%', height: '100%' },
  exploreTabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  exploreTab: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  accountError: { padding: 12, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center' },
  feeds: { flex: 1 },
  toolbar: { paddingHorizontal: 13, paddingVertical: 7, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  world: { minHeight: 44, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
