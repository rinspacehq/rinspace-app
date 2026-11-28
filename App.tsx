import 'react-native-url-polyfill/auto';

import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Button, Linking, Platform, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { AccountDrawer } from './src/AccountDrawer';
import type { DrawerAction } from './src/AccountDrawer';
import { accountDrawerScript, accountFromMessage } from './src/accountDrawerBridge';
import type { DrawerAccount } from './src/accountDrawerBridge';
import { navigationTarget, siteOrigin, startUrl } from './src/navigation';

const drawerScript = accountDrawerScript(Platform.OS === 'ios');

function RinspaceSite() {
  const web = useRef<WebView<unknown>>(null);
  const webHistory = useRef({ canGoBack: false, canGoForward: false });
  const [source, setSource] = useState(startUrl);
  const [loadFailed, setLoadFailed] = useState(false);
  const [account, setAccount] = useState<DrawerAccount | null>(null);
  const dark = useColorScheme() === 'dark';
  const theme = dark ? styles.dark : styles.light;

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
    const method = action.type === 'web-menu' ? 'openWebMenu' : 'focusTrigger';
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
        injectedJavaScript={drawerScript}
        injectedJavaScriptForMainFrameOnly
        onMessage={({ nativeEvent }) => {
          const { canGoBack, canGoForward } = webHistory.current;
          const allowEdgeSwipe = Platform.OS === 'ios' && !canGoBack && !canGoForward;
          const next = accountFromMessage(nativeEvent.url, nativeEvent.data, allowEdgeSwipe);
          if (next) setAccount(current => current ?? next);
        }}
        onNavigationStateChange={navigation => { webHistory.current = navigation; }}
        onLoadStart={() => { setLoadFailed(false); setAccount(null); }}
        onError={() => setLoadFailed(true)}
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
      {loadFailed && (
        <View style={[StyleSheet.absoluteFill, styles.error, theme]} accessibilityRole="alert">
          <Text style={dark ? styles.lightText : styles.darkText}>暂时无法打开芥子环</Text>
          <Button title="重试" onPress={() => { setLoadFailed(false); web.current?.reload(); }} />
        </View>
      )}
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
  error: { alignItems: 'center', justifyContent: 'center', gap: 12 },
});
