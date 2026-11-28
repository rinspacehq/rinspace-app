import Feather from '@expo/vector-icons/Feather';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountDrawer } from '../AccountDrawer';
import type { DrawerAction } from '../AccountDrawer';
import { siteOrigin, startUrl } from '../navigation';
import type { Feed, Status } from './api';
import { secureUrl } from './api';
import type { InnerSession } from './auth';
import type { BrowseKind } from '../outer/Browse';
import type { ReplyTarget } from './Compose';
import { Discover } from './Discover';
import type { DiscoveryMode } from './Discover';
import { FeedTabs, Timeline } from './Timeline';
import { Action, IconButton, isChinese, t, usePalette } from './ui';

export type Routes = {
  Inner: undefined;
  Article: { id: string };
  ArticleEditor: { id?: string } | undefined;
  Notifications: undefined;
  Bookmarks: undefined;
  Profile: { acct: string };
  InnerTopic: { name: string };
  InnerSearch: undefined;
  AppInfo: undefined;
  RecentArticles: undefined;
  Graph: undefined;
  Browse: { kind: BrowseKind; tagId?: string; title?: string };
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

const exploreTabs: { key: 'posts' | DiscoveryMode; text: string }[] = [
  { key: 'posts', text: t('推文', 'Posts') },
  { key: 'topics', text: t('话题', 'Topics') },
  { key: 'news', text: t('新闻', 'News') },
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

export function InnerScreen({ navigation, auth, onLink, onOuter, posted, visible, update }: {
  navigation: StackNav;
  auth: InnerSession;
  onLink: (url: string) => void;
  onOuter: () => void;
  visible: boolean;
  posted?: Status;
  update?: string;
}) {
  const palette = usePalette();
  const [selection, setSelection] = useState<Feed>();
  const [explore, setExplore] = useState<'posts' | DiscoveryMode>('posts');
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
    if (action.type === 'navigate') {
      if (action.path === '/bookmarks?world=inner') navigation.push('Bookmarks');
      else onLink(new URL(action.path, siteOrigin).href);
    }
    if (action.type === 'sign-out') void auth.signOut();
    if (action.type === 'sign-in') signIn(auth);
    if (action.type === 'app-info') navigation.push('AppInfo');
  }

  return (
    <SafeAreaView style={[styles.page, { backgroundColor: palette.background }]}>
      <View style={[styles.header, { borderBottomColor: palette.line }]}>
        <View style={styles.brand}>
          <Image source={require('../../assets/icon.png')} style={styles.logo} />
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]} numberOfLines={1}>{t('芥子环', 'Rinspace')}</Text>
        </View>
        <View style={styles.headerActions}>
          <IconButton name="search" filled label={t('搜索', 'Search')} onPress={() => navigation.push('InnerSearch')} />
          {account && <IconButton name="bell" label={t('通知', 'Notifications')} onPress={() => navigation.push('Notifications')} />}
          <IconButton name="more-horizontal" label={t('更多', 'More')} onPress={showMore} />
          {account ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('个人账户', 'Your account')} hitSlop={4}
              onPress={() => setAccountOpen(true)} style={[styles.avatar, { borderColor: palette.line, backgroundColor: palette.surface }]}>
              {avatar ? <Image source={{ uri: avatar }} style={styles.avatarImage} /> : <Feather name="user" size={18} color={palette.text} />}
            </Pressable>
          ) : <IconButton name="user" label={t('个人账户', 'Your account')} onPress={() => setAccountOpen(true)} />}
        </View>
      </View>
      <FeedTabs tabs={account ? loggedInTabs : loggedOutTabs} selected={selected} onSelect={setSelection} />
      {selected === 'trending' && <FeedTabs tabs={exploreTabs} selected={explore} onSelect={setExplore} />}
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
          <Timeline key={`${account?.id ?? 'guest'}:${key}`} feed={key}
            active={visible && key === selected && (key !== 'trending' || explore === 'posts')}
            token={auth.session?.token}
            onOpen={id => navigation.push('Thread', { id })}
            onReply={status => openComposer(navigation, auth, status)}
            onLink={onLink}
            onPhoto={(url, description) => navigation.push('Photo', { url, description })}
            posted={posted}
            accountId={account?.id}
            requireAccount={() => signIn(auth)}
            reauthenticate={() => signIn(auth)} />
        ))}
        <Discover mode="topics" active={visible && selected === 'trending' && explore === 'topics'}
          openTopic={name => navigation.push('InnerTopic', { name })} />
        <Discover mode="news" active={visible && selected === 'trending' && explore === 'news'}
          openTopic={name => navigation.push('InnerTopic', { name })} />
      </View>
      <View style={[styles.toolbar, { borderTopColor: palette.line, backgroundColor: palette.background }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('翻到表世界', 'Flip to the outer world')} style={styles.world} onPress={onOuter}>
          <Feather name="layers" size={18} color={palette.text} />
          <Text style={{ color: palette.text, fontWeight: '600' }}>{t('表世界', 'Outer world')}</Text>
        </Pressable>
        <Action label={auth.busy === 'login' ? t('正在登录…', 'Signing in…') : t('发推文', 'New post')}
          disabled={Boolean(auth.busy)} onPress={() => openComposer(navigation, auth)} />
      </View>
      {accountOpen && <AccountDrawer app={{ update }} account={account ? {
        name: account.display_name || account.acct,
        handle: account.username,
        avatar,
        profilePath: `/@${encodeURIComponent(account.username)}?world=inner`,
        language: isChinese ? 'zh' : 'en',
        dark: palette.dark,
      } : { language: isChinese ? 'zh' : 'en', dark: palette.dark }} onAction={drawerAction} />}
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
  accountError: { padding: 12, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center' },
  feeds: { flex: 1 },
  toolbar: { paddingHorizontal: 13, paddingVertical: 7, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  world: { minHeight: 44, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
