import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { DarkTheme, DefaultTheme, NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, BackHandler, Keyboard, Linking, Platform, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { AccountDrawer } from './src/AccountDrawer';
import type { DrawerAction } from './src/AccountDrawer';
import { accountDrawerScript, accountFromMessage } from './src/accountDrawerBridge';
import type { DrawerAccount } from './src/accountDrawerBridge';
import { androidWebStyleScript } from './src/androidWebStyles';
import { navigationTarget, siteOrigin } from './src/navigation';
import type { Status } from './src/inner/api';
import { useInnerSession } from './src/inner/auth';
import { Compose } from './src/inner/Compose';
import { signIn } from './src/inner/Screen';
import { ReplyEntry } from './src/inner/ReplyEntry';
import { postSnippet } from './src/inner/postSnippet';
import type { ReplyTarget } from './src/inner/reply';
import type { Routes, StackNav } from './src/inner/Screen';
import { AccountConnections } from './src/inner/AccountConnections';
import { Profile, Topic } from './src/inner/Profile';
import { Thread } from './src/inner/Thread';
import { PhotoGallery } from './src/inner/PhotoGallery';
import { PublishNotice } from './src/inner/PublishNotice';
import { EditPost } from './src/inner/EditPost';
import { PostChangesProvider, usePostChanges } from './src/inner/PostActions';
import { Bookmarks } from './src/inner/Bookmarks';
import { listenToReplies } from './src/inner/replyPush';
import { nativeTarget } from './src/nativeLinks';
import type { NativeTarget } from './src/nativeLinks';
import { Graph } from './src/outer/Graph';
import { OuterAccount } from './src/outer/Account';
import { contentUrl } from './src/outer/api';
import { OuterBookmarks } from './src/outer/Bookmarks';
import { EditOuterProfile } from './src/outer/EditProfile';
import { useOuterProfile } from './src/outer/useProfile';
import { Browse } from './src/outer/Browse';
import { RecentArticles } from './src/outer/RecentArticles';
import { Sponsor, Wallet, openSupportPage } from './src/outer/Support';
import { AppInfo } from './src/updates/AppInfo';
import { useUpdates } from './src/updates/useUpdates';
import { NativeHome } from './src/shell/Home';
import { AccountSettings } from './src/shell/AccountSettings';
import { DetailFrame } from './src/shell/layout';
import { isHome } from './src/shell/navigation';
import type { OuterSection, RootTab, World } from './src/shell/navigation';
import { Article } from './src/outer/Article';
import { BookReader } from './src/outer/Book';
import { Comments } from './src/outer/Comments';
import { ArticleEditor, hasLegacyArticleDraft } from './src/outer/Editor';
import { ChooseWriting } from './src/outer/ChooseWriting';
import { Writing, useEditorLogout } from './src/outer/Writing';
import type { WritingTarget } from './src/outer/writing';
import { useOuterSession } from './src/outer/auth';
import { AccountLogin } from './src/outer/AccountLogin';
import { Feedback, t, usePalette } from './src/inner/ui';

const webScript = accountDrawerScript(Platform.OS === 'ios') + (Platform.OS === 'android' ? androidWebStyleScript : '');
const isChinese = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('zh');
const pageCopy = isChinese
  ? { loading: '正在加载页面…', failed: '暂时无法加载页面', detail: '请检查网络连接后重试。', retry: '重试' }
  : { loading: 'Loading the page…', failed: 'Couldn’t load the page', detail: 'Check your connection and try again.', retry: 'Retry' };

const detailsWithTabs = new Set<keyof Routes>(['AppInfo', 'RecentArticles', 'Article', 'BookReader', 'Graph', 'Browse', 'Bookmarks', 'Profile', 'AccountConnections', 'InnerTopic', 'Thread']);

function RinspaceSite({ initialUrl, onInner }: { initialUrl: string; onInner: () => void }) {
  const web = useRef<WebView<unknown>>(null);
  const webHistory = useRef({ canGoBack: false, canGoForward: false });
  const [source, setSource] = useState(() => new URL(initialUrl, siteOrigin).toString());
  const returning = useRef(false);
  const [account, setAccount] = useState<DrawerAccount | null>(null);
  const dark = useColorScheme() === 'dark';
  const theme = dark ? styles.dark : styles.light;
  const text = dark ? styles.lightText : styles.darkText;

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!webHistory.current.canGoBack) return false;
      web.current?.goBack();
      return true;
    });
    return () => subscription.remove();
  }, []);

  function returnToInner(url: string) {
    try {
      const candidate = new URL(url);
      if (candidate.origin !== siteOrigin || candidate.searchParams.get('world') !== 'inner' ||
        !['/', '/home', '/explore'].includes(candidate.pathname) || candidate.searchParams.has('rinspace_login') ||
        candidate.toString() === new URL(initialUrl, siteOrigin).toString()) return false;
      if (!returning.current) {
        returning.current = true;
        onInner();
      }
      return true;
    } catch {
      return false;
    }
  }

  function openSystemLink(url: string) {
    void Linking.openURL(url).catch(() => Alert.alert('无法打开链接'));
  }

  function finishAccountDrawer(action: DrawerAction) {
    setAccount(null);
    if (action.type === 'navigate') {
      web.current?.injectJavaScript(`if (location.origin === ${JSON.stringify(siteOrigin)}) location.assign(${JSON.stringify(action.path)}); true;`);
      return;
    }
    const method = action.type === 'sign-out' ? 'signOut' : 'focusTrigger';
    web.current?.injectJavaScript(`window.rinspaceAppAccountDrawer?.${method}(); true;`);
  }

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={[styles.screen, theme]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <WebView<unknown>
        ref={web}
        source={{ uri: source }}
        originWhitelist={['*']}
        mixedContentMode="never"
        allowFileAccess={false}
        allowsBackForwardNavigationGestures
        startInLoadingState
        renderLoading={() => (
          <View style={[StyleSheet.absoluteFill, styles.pageStatus, theme]} accessibilityLiveRegion="polite">
            <ActivityIndicator color={dark ? '#b3d3f2' : '#295575'} />
            <Text style={text}>{pageCopy.loading}</Text>
          </View>
        )}
        renderError={() => (
          <View style={[StyleSheet.absoluteFill, styles.pageStatus, theme]} accessibilityLiveRegion="polite">
            <Text accessibilityRole="header" style={[styles.statusHeading, text]}>{pageCopy.failed}</Text>
            <Text style={[styles.statusDetail, text]}>{pageCopy.detail}</Text>
            <Pressable accessibilityRole="button" style={styles.retry} onPress={() => web.current?.reload()}>
              <Text style={styles.retryText}>{pageCopy.retry}</Text>
            </Pressable>
          </View>
        )}
        injectedJavaScript={webScript}
        injectedJavaScriptForMainFrameOnly
        onMessage={({ nativeEvent }) => {
          const { canGoBack, canGoForward } = webHistory.current;
          const allowEdgeSwipe = Platform.OS === 'ios' && !canGoBack && !canGoForward;
          const next = accountFromMessage(nativeEvent.url, nativeEvent.data, allowEdgeSwipe);
          if (next) setAccount(current => current ?? next);
        }}
        onNavigationStateChange={navigation => {
          webHistory.current = navigation;
          returnToInner(navigation.url);
        }}
        onLoadStart={() => setAccount(null)}
        onShouldStartLoadWithRequest={request => {
          if (request.isTopFrame === false) return true;
          const target = navigationTarget(request.url);
          if (target === 'system') openSystemLink(request.url);
          return target === 'site' && !returnToInner(request.url);
        }}
        onOpenWindow={({ nativeEvent: { targetUrl } }) => {
          const target = navigationTarget(targetUrl);
          if (target === 'site') setSource(targetUrl);
          if (target === 'system') openSystemLink(targetUrl);
        }}
      />
      {account && <AccountDrawer account={account} onAction={finishAccountDrawer} />}
    </SafeAreaView>
  );
}

const Stack = createNativeStackNavigator<Routes>();
const worldKey = '@rinspace/current-world';

function Navigation() {
  const palette = usePalette();
  const outer = useOuterSession();
  const outerIdentity = useOuterProfile(outer.user?.id, outer.token);
  const inner = useInnerSession(outer);
  const editorLogout = useEditorLogout();
  async function signOutAccount() {
    if (!outer.getSessionId()) return inner.signOut();
    if (inner.busy) return false;
    if (outer.user && !await editorLogout.end(outer.user.id)) {
      Alert.alert(t('写作会话暂时无法退出，请重试', 'Could not sign out of the editor. Please try again.'));
      return false;
    }
    if (!await outer.signOut()) return false;
    return inner.signOut(true);
  }
  const primarySid = outer.getSessionId();
  const auth = {
    ...inner,
    session: inner.session?.parentSid === primarySid ? inner.session : null,
    signOut: signOutAccount,
  };
  const account = { ...outer, signOut: signOutAccount };
  const updates = useUpdates();
  const nav = useNavigationContainerRef<Routes>();
  const [world, setWorld] = useState<World>();
  const [tab, setTab] = useState<RootTab>('home');
  const [section, setSection] = useState<OuterSection>('community');
  const syncAttempt = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (world !== 'inner') {
      syncAttempt.current = undefined;
      return;
    }
    if (!outer.user || outer.busy || inner.busy || !primarySid) return;
    if (syncAttempt.current === primarySid || inner.session?.parentSid === primarySid) return;
    syncAttempt.current = primarySid;
    void inner.signIn(false);
  }, [inner.busy, inner.session?.parentSid, inner.signIn, outer.busy, outer.user, primarySid, world]);

  const activeTab = useRef<RootTab>('home');
  const activeSection = useRef<OuterSection>('community');
  const selectTab = useCallback((next: RootTab) => {
    activeTab.current = next;
    setTab(next);
  }, []);
  const selectSection = useCallback((next: OuterSection) => {
    activeSection.current = next;
    setSection(next);
  }, []);
  const activeWorld = useRef<World | undefined>(undefined);
  const priorWorld = useRef<World | undefined>(undefined);
  const pendingLink = useRef<NativeTarget | undefined>(undefined);

  const chooseWorld = useCallback((value: World, remember = true) => {
    if (activeWorld.current === value) return;
    priorWorld.current = remember ? activeWorld.current : undefined;
    activeWorld.current = value;
    setWorld(value);
    selectSection('community');
    selectTab('home');
    void AsyncStorage.setItem(worldKey, value).catch(() => undefined);
  }, [selectSection, selectTab]);

  const selectRootTab = useCallback((next: RootTab) => {
    const current = activeWorld.current;
    if (next === 'home' && current && isHome(current, activeTab.current, activeSection.current)) {
      chooseWorld(current === 'inner' ? 'outer' : 'inner');
      return;
    }
    if (next === 'home') selectSection('community');
    selectTab(next);
  }, [chooseWorld, selectSection, selectTab]);

  const openTarget = useCallback((target: NativeTarget) => {
    if (!nav.isReady()) {
      pendingLink.current = target;
      return;
    }
    if (target.screen === 'Home') {
      chooseWorld(target.world);
      selectSection('community');
      selectTab('home');
      nav.navigate('Inner');
    } else if (target.screen === 'Profile') {
      chooseWorld('inner');
      nav.navigate('Profile', { acct: target.acct });
    } else if (target.screen === 'InnerTopic') {
      chooseWorld('inner');
      nav.navigate('InnerTopic', { name: target.name });
    } else if (target.screen === 'BookReader') {
      chooseWorld('outer');
      nav.navigate('BookReader', { id: target.id, chapter: target.chapter });
    } else if (target.screen === 'TagDetail') {
      chooseWorld('outer');
      nav.navigate('Browse', { kind: 'tag', tagId: target.id });
    } else {
      chooseWorld(target.screen === 'Thread' ? 'inner' : 'outer');
      nav.navigate(target.screen, { id: target.id });
    }
  }, [chooseWorld, nav, selectSection, selectTab]);

  useEffect(() => {
    let mounted = true;
    void AsyncStorage.getItem(worldKey).catch(() => null).then(saved => {
      if (mounted && !activeWorld.current) chooseWorld(saved === 'outer' ? 'outer' : 'inner', false);
    });
    const open = (url: string) => {
      if (!mounted) return;
      const target = nativeTarget(url);
      if (target) openTarget(target);
    };
    void Linking.getInitialURL().then(url => { if (url) open(url); }).catch(() => undefined);
    const links = Linking.addEventListener('url', ({ url }) => open(url));
    const removePush = listenToReplies(open);
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nav.getCurrentRoute()?.name !== 'Inner') return false;
      if (activeTab.current !== 'home') {
        selectTab('home');
        return true;
      }
      if (activeWorld.current === 'outer' && activeSection.current !== 'community') {
        selectSection('community');
        return true;
      }
      if (!priorWorld.current) return false;
      chooseWorld(priorWorld.current, false);
      return true;
    });
    return () => { mounted = false; links.remove(); removePush(); back.remove(); };
  }, [chooseWorld, nav, openTarget, selectSection, selectTab]);
  const [posted, setPosted] = useState<Status>();
  const [recentReplies, setRecentReplies] = useState<{ account: string; items: Status[] }>();
  const [replyDraft, setReplyDraft] = useState<{ target: ReplyTarget; screenKey: string }>();
  const [publishNotice, setPublishNotice] = useState<{
    id: string; account: string; kind: 'post' | 'edit'; screenKey: string; inline: boolean;
  }>();
  const [screenKey, setScreenKey] = useState<string>();
  const dismissPublishNotice = useCallback(() => setPublishNotice(undefined), []);
  const closeReply = useCallback(() => {
    Keyboard.dismiss();
    setReplyDraft(undefined);
  }, []);
  useEffect(() => {
    if (replyDraft && (replyDraft.screenKey !== screenKey || !auth.session)) closeReply();
  }, [auth.session, closeReply, replyDraft, screenKey]);
  useEffect(() => {
    if (!publishNotice) return;
    const timer = setTimeout(dismissPublishNotice, 12_000);
    return () => clearTimeout(timer);
  }, [dismissPublishNotice, publishNotice]);
  const activeNotice = publishNotice?.account === auth.session?.account.id ? publishNotice : undefined;
  const activeReply = replyDraft?.screenKey === screenKey ? replyDraft?.target : undefined;
  const replying = Boolean(activeReply && auth.session);
  const currentPost = posted?.account.id === auth.session?.account.id ? posted : undefined;
  const currentReplies = recentReplies?.account === auth.session?.account.id ? recentReplies?.items : undefined;
  const baseTheme = palette.dark ? DarkTheme : DefaultTheme;
  const theme = { ...baseTheme, colors: {
    ...baseTheme.colors, background: palette.background, card: palette.background, border: palette.line,
    text: palette.text, primary: palette.accent,
  } };

  function openLink(navigation: StackNav, raw: string) {
    const url = new URL(raw);
    const target = nativeTarget(raw);
    if (target?.screen === 'Article' || target?.screen === 'Thread') navigation.push(target.screen, { id: target.id });
    else if (target?.screen === 'BookReader') navigation.push('BookReader', { id: target.id, chapter: target.chapter });
    else if (target?.screen === 'TagDetail') navigation.push('Browse', { kind: 'tag', tagId: target.id });
    else if (target?.screen === 'Profile') navigation.push('Profile', { acct: target.acct });
    else if (target?.screen === 'InnerTopic') navigation.push('InnerTopic', { name: target.name });
    else if (target?.screen === 'Home') openTarget(target);
    else if (navigationTarget(raw) === 'site' && url.pathname === '/wallet') {
      if (url.search || url.hash) void openSupportPage(raw);
      else navigation.push('Wallet');
    } else if (navigationTarget(raw) === 'site' && url.pathname === '/sponsor') navigation.push('Sponsor');
    else if (url.origin === siteOrigin) navigation.push('Web', { url: raw });
    else if (navigationTarget(raw) === 'system') void Linking.openURL(raw).catch(() => Alert.alert(t('无法打开链接', 'Couldn’t open link')));
  }

  function publish(navigation: Pick<StackNav, 'push'>) {
    if (activeWorld.current === 'inner') {
      const open = () => navigation.push('Compose');
      if (auth.session) open();
      else signIn(auth, open);
    } else void openWriting(navigation);
  }

  async function openWriting(navigation: Pick<StackNav, 'push'>, target?: WritingTarget) {
    if (!await outer.signIn()) return;
    const actor = outer.user?.id;
    if (target?.kind === 'article' && actor && await hasLegacyArticleDraft(actor, target.id)) {
      Alert.alert(t('本机还有旧版草稿', 'Earlier draft on this device'), undefined, [
        { text: t('恢复旧稿', 'Recover draft'), onPress: () => navigation.push('ArticleEditor', { id: target.id, legacyOwner: actor }) },
        { text: t('打开 TeXlyre', 'Open TeXlyre'), onPress: () => navigation.push('Writing', { target }) },
      ]);
    } else if (target) navigation.push('Writing', { target });
    else navigation.push('ChooseWriting');
  }

  function openReply(status: Status) {
    const key = nav.getCurrentRoute()?.key;
    if (!key) return;
    const target: ReplyTarget = {
      id: status.id, visibility: status.visibility, account: status.account,
      preview: status.spoiler_text || postSnippet(status.content) ||
        (status.media_attachments.length ? t('媒体附件', 'Media attachments') :
          status.poll ? t('投票', 'Poll') : status.quote ? t('引用推文', 'Quoted post') : ''),
    };
    const open = () => {
      if (nav.getCurrentRoute()?.key === key) {
        dismissPublishNotice();
        setReplyDraft({ target, screenKey: key });
      }
    };
    if (auth.session) open();
    else signIn(auth, open);
  }

  function replyPosted(status: Status) {
    setRecentReplies(previous => {
      const earlier = previous?.account === status.account.id ? previous.items : [];
      return { account: status.account.id, items: [status, ...earlier.filter(item => item.id !== status.id)].slice(0, 20) };
    });
    closeReply();
    AccessibilityInfo.announceForAccessibility(t('已回复', 'Reply sent'));
  }

  function confirmPublished(navigation: StackNav, status: Status, kind: 'post' | 'edit') {
    const state = navigation.getState();
    const destination = state.routes[state.index - 1];
    if (destination) setPublishNotice({
      id: status.id, account: status.account.id, kind, screenKey: destination.key, inline: destination.name === 'Thread',
    });
    navigation.goBack();
  }

  return (
    <NavigationContainer ref={nav} theme={theme} onStateChange={() => setScreenKey(nav.getCurrentRoute()?.key)} onReady={() => {
      setScreenKey(nav.getCurrentRoute()?.key);
      const next = pendingLink.current;
      pendingLink.current = undefined;
      if (next) openTarget(next);
    }}>
      {editorLogout.browser}
      {outer.loginOpen && <AccountLogin completeLogin={outer.completeLogin} close={outer.closeLogin} />}
      <StatusBar style={palette.dark ? 'light' : 'dark'} />
      <PostChangesProvider account={auth.session?.account.id}>
      <ReplyEntry.Provider value={openReply}>
      <View style={styles.screen}>
      <View style={styles.screen} accessibilityElementsHidden={replying} importantForAccessibility={replying ? 'no-hide-descendants' : 'auto'}>
      <Stack.Navigator screenOptions={{ headerBackButtonDisplayMode: 'minimal', headerTintColor: palette.accent }}
        screenLayout={({ children, route, navigation }) => detailsWithTabs.has(route.name) ?
          <DetailFrame publish={() => publish(navigation)} publishBusy={world === 'inner' && Boolean(auth.busy)} select={next => {
            if (next === 'home') selectSection('community');
            selectTab(next);
            navigation.popToTop();
          }}>{children}</DetailFrame> : <>{children}</>}>
        <Stack.Screen name="Inner" options={{ headerShown: false }}>
          {({ navigation }) => world ? <NativeHome world={world} tab={tab} select={selectRootTab}
            section={section} selectSection={selectSection} auth={auth} outer={account} navigation={navigation}
            outerProfile={outerIdentity.profile}
            link={url => openLink(navigation, url)} signInOuter={outer.signIn}
            update={updates.available} posted={currentPost} publish={() => publish(navigation)} /> : <Feedback loading />}
        </Stack.Screen>
        <Stack.Screen name="AppInfo" options={{ title: t('关于 App', 'About the app') }}>
          {() => <AppInfo updates={updates} />}
        </Stack.Screen>
        <Stack.Screen name="RecentArticles" options={{ title: t('最近阅读', 'Recently read') }}>
          {({ navigation }) => <RecentArticles open={id => navigation.push('Article', { id })} />}
        </Stack.Screen>
        <Stack.Screen name="Wallet" component={Wallet} options={{ title: t('钱包', 'Wallet') }} />
        <Stack.Screen name="Sponsor" component={Sponsor} options={{ title: t('赞助', 'Sponsor') }} />
        <Stack.Screen name="AppSettings" options={{ title: t('设置', 'Settings') }}>
          {({ navigation, route }) => <AccountSettings world={route.params.world} token={auth.session?.token}
            openProfile={() => navigation.push(outerIdentity.profile ? 'OuterProfileEdit' : 'OuterProfile')}
            openAbout={() => navigation.push('AppInfo')} openWeb={url => navigation.push('Web', { url })} />}
        </Stack.Screen>
        <Stack.Screen name="OuterProfile" options={{ title: t('个人主页', 'Profile') }}>
          {({ navigation }) => <OuterAccount key={outer.user?.id ?? 'guest'} view="profile" accountId={outer.user?.id}
            token={outer.token} name={outer.user?.displayName} signIn={outer.signIn} identity={outerIdentity}
            open={item => navigation.push('Article', { id: item.id })} openEditor={target => void openWriting(navigation, target)}
            openEdit={() => navigation.push('OuterProfileEdit')} openBookmarks={() => navigation.push('OuterBookmarks')}
            openCreator={() => navigation.push('CreatorCenter')} openWeb={url => navigation.push('Web', { url })} />}
        </Stack.Screen>
        <Stack.Screen name="OuterProfileEdit" options={{ title: t('编辑资料', 'Edit profile') }}>
          {({ navigation }) => outerIdentity.profile && <EditOuterProfile key={outerIdentity.profile.id}
            profile={outerIdentity.profile} getToken={outer.getToken} saved={profile => {
              outerIdentity.accept(profile);
              navigation.goBack();
            }} />}
        </Stack.Screen>
        <Stack.Screen name="OuterBookmarks" options={({ route }) => ({ title: route.params?.title || t('收藏', 'Bookmarks') })}>
          {({ navigation, route }) => <OuterBookmarks key={`${outer.user?.id ?? 'guest'}:${route.params?.folderId ?? ''}`}
            token={outer.token} folderId={route.params?.folderId} signIn={outer.signIn}
            openFolder={folder => navigation.push('OuterBookmarks', { folderId: folder.id, title: folder.name })}
            open={entry => openLink(navigation, contentUrl(entry))} />}
        </Stack.Screen>
        <Stack.Screen name="CreatorCenter" options={{ title: t('创作中心', 'Creator center') }}>
          {({ navigation }) => <OuterAccount key={outer.user?.id ?? 'guest'} view="creator" accountId={outer.user?.id}
            token={outer.token} name={outer.user?.displayName} signIn={outer.signIn} identity={outerIdentity}
            open={item => navigation.push('Article', { id: item.id })} openEditor={target => void openWriting(navigation, target)}
            openEdit={() => navigation.push('OuterProfileEdit')} openBookmarks={() => navigation.push('OuterBookmarks')}
            openCreator={() => navigation.push('CreatorCenter')} openWeb={url => navigation.push('Web', { url })} />}
        </Stack.Screen>
        <Stack.Screen name="Article" options={{ title: t('阅读', 'Read') }}>
          {({ navigation, route }) => <Article navigation={navigation} id={route.params.id} accountId={outer.user?.id}
            edit={target => void openWriting(navigation, target)} onLink={url => openLink(navigation, url)}
            openOriginal={url => navigation.push('Web', { url })}
            openTag={(tagId, title) => navigation.push('Browse', { kind: 'tag', tagId, title })} />}
        </Stack.Screen>
        <Stack.Screen name="Comments" options={{ title: t('评论', 'Comments') }}>
          {({ navigation, route }) => <Comments {...route.params} auth={outer}
            onLink={url => openLink(navigation, url)} signIn={outer.signIn} />}
        </Stack.Screen>
        <Stack.Screen name="BookReader" options={{ title: t('阅读', 'Read') }}>
          {({ navigation, route }) => <BookReader key={route.params.id} navigation={navigation} id={route.params.id}
            chapter={route.params.chapter} onLink={url => openLink(navigation, url)} />}
        </Stack.Screen>
        <Stack.Screen name="ChooseWriting" options={{ headerShown: false, presentation: 'transparentModal', animation: 'fade' }}>
          {({ navigation }) => <ChooseWriting navigation={navigation} auth={outer} />}
        </Stack.Screen>
        <Stack.Screen name="Writing" options={{ headerShown: false }}>
          {({ navigation, route }) => <Writing navigation={navigation} auth={outer} params={route.params} />}
        </Stack.Screen>
        <Stack.Screen name="ArticleEditor" options={{ title: t('写文章', 'Write article') }}>
          {({ navigation, route }) => <ArticleEditor auth={outer} id={route.params?.id} legacyOwner={route.params?.legacyOwner} open={id => navigation.replace('Article', { id })} onLink={url => openLink(navigation, url)} />}
        </Stack.Screen>
        <Stack.Screen name="Graph" options={{ title: t('知识图谱', 'Knowledge graph') }}>
          {({ navigation }) => <Graph open={url => openLink(navigation, url)}
            openTag={(id, title) => navigation.push('Browse', { kind: 'tag', tagId: id, title })} />}
        </Stack.Screen>
        <Stack.Screen name="Browse" options={({ route }) => ({ title: route.params.title
          ?? (route.params.kind === 'books' ? t('书库', 'Library') : route.params.kind === 'search' ? t('搜索', 'Search') : t('标签', 'Tags')) })}>
          {({ navigation, route }) => <Browse kind={route.params.kind} tagId={route.params.tagId}
            open={id => navigation.push('Article', { id })}
            onLink={url => openLink(navigation, url)}
            openTag={(id, title) => navigation.push('Browse', { kind: 'tag', tagId: id, title })} />}
        </Stack.Screen>
        <Stack.Screen name="Bookmarks" options={{ title: t('收藏', 'Bookmarks') }}>
          {({ navigation }) => auth.session ? <Bookmarks key={auth.session.account.id} token={auth.session.token} accountId={auth.session.account.id}
            open={id => navigation.push('Thread', { id })} reply={openReply}
            link={url => openLink(navigation, url)} photos={(photos, selectedId) => navigation.push('Photos', { photos, selectedId })} /> :
            <Feedback message={t('请先登录', 'Sign in first')} />}
        </Stack.Screen>
        <Stack.Screen name="Profile" options={{ title: t('个人主页', 'Profile') }}>
          {({ navigation, route }) => <Profile key={route.params.acct} acct={route.params.acct} auth={auth}
            navigation={navigation} onLink={url => openLink(navigation, url)} />}
        </Stack.Screen>
        <Stack.Screen name="AccountConnections" options={({ route }) => ({
          title: route.params.kind === 'followers' ? t('关注者', 'Followers') : t('正在关注', 'Following'),
        })}>
          {({ navigation, route }) => <AccountConnections {...route.params} token={auth.session?.token}
            open={acct => navigation.push('Profile', { acct })} authenticate={() => signIn(auth)} />}
        </Stack.Screen>
        <Stack.Screen name="InnerTopic" options={({ route }) => ({ title: `#${route.params.name}` })}>
          {({ navigation, route }) => <Topic name={route.params.name} auth={auth}
            navigation={navigation} onLink={url => openLink(navigation, url)} />}
        </Stack.Screen>
        <Stack.Screen name="Thread" options={{ title: t('会话', 'Conversation') }}>
          {({ navigation, route }) => <Thread id={route.params.id} token={auth.session?.token} accountId={auth.session?.account.id}
            requireAccount={() => signIn(auth)}
            open={id => navigation.push('Thread', { id })} reply={openReply}
            link={url => openLink(navigation, url)} photos={(photos, selectedId) => navigation.push('Photos', { photos, selectedId })}
            posted={currentReplies} confirmation={activeNotice?.screenKey === route.key && <PublishNotice inline
              id={activeNotice.id} kind={activeNotice.kind} open={id => navigation.push('Thread', { id })} dismiss={dismissPublishNotice} />} />}
        </Stack.Screen>
        <Stack.Screen name="Compose" options={{ title: t('发推文', 'New post') }}>
          {({ navigation }) => auth.session ? <Compose
            account={auth.session.account} token={auth.session.token} navigation={navigation}
            onPosted={status => {
              setPosted(status);
              confirmPublished(navigation, status, 'post');
            }} /> : <Feedback loading={auth.busy === 'login'} message={t('登录后继续', 'Sign in to continue')}
            retry={auth.busy ? undefined : () => signIn(auth)} />}
        </Stack.Screen>
        <Stack.Screen name="EditPost" options={{ title: t('编辑推文', 'Edit post') }}>
          {({ navigation, route }) => auth.session ? <EditPostScreen id={route.params.id} accountId={auth.session.account.id}
            token={auth.session.token} onSaved={status => {
              confirmPublished(navigation, status, 'edit');
            }} /> : <Feedback message={t('请先登录', 'Sign in first')} />}
        </Stack.Screen>
        <Stack.Screen name="Photos" options={{ title: t('图片', 'Photos'),
          headerStyle: { backgroundColor: '#101418' }, headerTintColor: '#f5f7fa', headerShadowVisible: false,
        }}>
          {({ route }) => <PhotoGallery {...route.params} />}
        </Stack.Screen>
        <Stack.Screen name="Web" options={{ title: t('芥子环', 'Rinspace') }}>
          {({ navigation, route }) => <RinspaceSite initialUrl={route.params.url} onInner={() => { chooseWorld('inner'); selectTab('home'); navigation.popToTop(); }} />}
        </Stack.Screen>
      </Stack.Navigator>
      {activeNotice && !activeNotice.inline && activeNotice.screenKey === screenKey && <PublishNotice id={activeNotice.id}
        kind={activeNotice.kind} open={id => nav.navigate('Thread', { id })} dismiss={dismissPublishNotice} />}
      </View>
      {activeReply && auth.session && <Compose key={`${auth.session.account.id}:${activeReply.id}`}
        account={auth.session.account} token={auth.session.token} reply={activeReply} close={closeReply} onPosted={replyPosted} />}
      </View>
      </ReplyEntry.Provider>
      </PostChangesProvider>
    </NavigationContainer>
  );
}

function EditPostScreen({ id, accountId, token, onSaved }: {
  id: string;
  accountId: string;
  token: string;
  onSaved: (status: Status) => void;
}) {
  const { update } = usePostChanges();
  return <EditPost id={id} accountId={accountId} token={token} onSaved={status => { update(status); onSaved(status); }} />;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Navigation />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  light: { backgroundColor: '#ffffff' },
  dark: { backgroundColor: '#121212' },
  darkText: { color: '#151515' },
  lightText: { color: '#ffffff' },
  pageStatus: { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  statusHeading: { fontSize: 21, fontWeight: '600', textAlign: 'center' },
  statusDetail: { fontSize: 16, textAlign: 'center' },
  retry: { minHeight: 48, borderRadius: 10, paddingHorizontal: 24, marginTop: 8, justifyContent: 'center', backgroundColor: '#295575' },
  retryText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
});
