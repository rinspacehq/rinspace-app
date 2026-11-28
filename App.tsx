import 'react-native-url-polyfill/auto';

import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Linking, Platform, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { AccountDrawer } from './src/AccountDrawer';
import type { DrawerAction } from './src/AccountDrawer';
import { accountDrawerScript, accountFromMessage } from './src/accountDrawerBridge';
import type { DrawerAccount } from './src/accountDrawerBridge';
import { androidWebStyleScript } from './src/androidWebStyles';
import { navigationTarget, siteOrigin, startUrl } from './src/navigation';

const webScript = accountDrawerScript(Platform.OS === 'ios') + (Platform.OS === 'android' ? androidWebStyleScript : '');
const isChinese = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('zh');
const pageCopy = isChinese
  ? { loading: '正在加载页面…', failed: '暂时无法加载页面', detail: '请检查网络连接后重试。', retry: '重试' }
  : { loading: 'Loading the page…', failed: 'Couldn’t load the page', detail: 'Check your connection and try again.', retry: 'Retry' };

function RinspaceSite() {
  const web = useRef<WebView<unknown>>(null);
  const webHistory = useRef({ canGoBack: false, canGoForward: false });
  const [source, setSource] = useState(startUrl);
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
    <SafeAreaView style={[styles.screen, theme]}>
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
        onNavigationStateChange={navigation => { webHistory.current = navigation; }}
        onLoadStart={() => setAccount(null)}
        onShouldStartLoadWithRequest={request => {
          if (request.isTopFrame === false) return true;
          const target = navigationTarget(request.url);
          if (target === 'system') openSystemLink(request.url);
          return target === 'site';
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

export default function App() {
  return (
    <SafeAreaProvider>
      <RinspaceSite />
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
