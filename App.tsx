import 'react-native-url-polyfill/auto';

import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Button, Linking, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { navigationTarget, startUrl } from './src/navigation';

function RinspaceSite() {
  const web = useRef<WebView<unknown>>(null);
  const canGoBack = useRef(false);
  const [source, setSource] = useState(startUrl);
  const [loadFailed, setLoadFailed] = useState(false);
  const dark = useColorScheme() === 'dark';
  const theme = dark ? styles.dark : styles.light;

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack.current) return false;
      web.current?.goBack();
      return true;
    });
    return () => subscription.remove();
  }, []);

  function openSystemLink(url: string) {
    void Linking.openURL(url).catch(() => Alert.alert('无法打开链接'));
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
        onNavigationStateChange={navigation => { canGoBack.current = navigation.canGoBack; }}
        onLoadStart={() => setLoadFailed(false)}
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
