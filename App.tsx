import 'react-native-url-polyfill/auto';

import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Image, Linking, Platform, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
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
import { InnerScreen, openComposer, signIn } from './src/inner/Screen';
import type { Routes, StackNav } from './src/inner/Screen';
import { Thread } from './src/inner/Thread';
import { Feedback, t, usePalette } from './src/inner/ui';

const webScript = accountDrawerScript(Platform.OS === 'ios') + (Platform.OS === 'android' ? androidWebStyleScript : '');
const isChinese = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('zh');
const pageCopy = isChinese
  ? { loading: '正在加载页面…', failed: '暂时无法加载页面', detail: '请检查网络连接后重试。', retry: '重试' }
  : { loading: 'Loading the page…', failed: 'Couldn’t load the page', detail: 'Check your connection and try again.', retry: 'Retry' };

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

function Navigation() {
  const palette = usePalette();
  const auth = useInnerSession();
  const [posted, setPosted] = useState<{ status: Status; parent?: string }>();
  const currentPost = posted?.status.account.id === auth.session?.account.id ? posted : undefined;
  const baseTheme = palette.dark ? DarkTheme : DefaultTheme;
  const theme = { ...baseTheme, colors: {
    ...baseTheme.colors, background: palette.background, card: palette.background, border: palette.line,
    text: palette.text, primary: palette.accent,
  } };

  function openLink(navigation: StackNav, raw: string) {
    const url = new URL(raw);
    if (url.origin === siteOrigin) navigation.push('Web', { url: raw });
    else if (navigationTarget(raw) === 'system') void Linking.openURL(raw).catch(() => Alert.alert(t('无法打开链接', 'Couldn’t open link')));
  }

  return (
    <NavigationContainer theme={theme}>
      <StatusBar style={palette.dark ? 'light' : 'dark'} />
      <Stack.Navigator screenOptions={{ headerBackButtonDisplayMode: 'minimal', headerTintColor: palette.accent }}>
        <Stack.Screen name="Inner" options={{ headerShown: false }}>
          {({ navigation }) => <InnerScreen navigation={navigation} auth={auth} posted={currentPost?.status} onLink={url => openLink(navigation, url)} />}
        </Stack.Screen>
        <Stack.Screen name="Thread" options={{ title: t('会话', 'Conversation') }}>
          {({ navigation, route }) => <Thread id={route.params.id} token={auth.session?.token}
            open={id => navigation.push('Thread', { id })} reply={status => openComposer(navigation, auth, status)}
            link={url => openLink(navigation, url)} photo={(url, description) => navigation.push('Photo', { url, description })}
            posted={currentPost?.parent === route.params.id ? currentPost.status : undefined} />}
        </Stack.Screen>
        <Stack.Screen name="Compose" options={({ route }) => ({ title: route.params.reply ? t('回复', 'Reply') : t('发推文', 'New post') })}>
          {({ navigation, route }) => auth.session ? <Compose
            account={auth.session.account} token={auth.session.token} reply={route.params.reply}
            onPosted={status => {
              setPosted({ status, parent: route.params.reply?.id });
              navigation.goBack();
            }} /> : <Feedback loading={auth.busy === 'login'} message={t('登录后继续', 'Sign in to continue')}
            retry={auth.busy ? undefined : () => signIn(auth)} />}
        </Stack.Screen>
        <Stack.Screen name="Photo" options={{ title: t('图片', 'Photo') }}>
          {({ route }) => <SafeAreaView style={styles.photo} edges={['bottom', 'left', 'right']}>
            <Image style={styles.screen} resizeMode="contain" source={{ uri: route.params.url }}
              accessibilityLabel={route.params.description ?? t('推文图片', 'Post image')} />
          </SafeAreaView>}
        </Stack.Screen>
        <Stack.Screen name="Web" options={{ title: t('芥子环', 'Rinspace') }}>
          {({ navigation, route }) => <RinspaceSite initialUrl={route.params.url} onInner={() => navigation.goBack()} />}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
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
  photo: { flex: 1, backgroundColor: '#121212' },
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
