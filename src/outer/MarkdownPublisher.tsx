import { usePreventRemove } from '@react-navigation/native';
import type { NavigationAction } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Keyboard, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import type { StackNav } from '../inner/Screen';
import { Action, Feedback, t, usePalette } from '../inner/ui';
import { navigationTarget, siteOrigin } from '../navigation';
import { hasLegacyArticleDraft } from './Editor';
import { isWriterPage, writerHostScript, writerMessage, writerUrl } from './writerHost';
import type { WriterPane } from './writerHost';

const initialLayout: { compact: boolean; nextEnabled: boolean; pane: WriterPane } = {
  compact: false, nextEnabled: false, pane: 'write',
};

export function MarkdownPublisher({ navigation, accountId, id }: {
  navigation: StackNav;
  accountId?: string;
  id?: string;
}) {
  const palette = usePalette();
  const source = useMemo(() => ({ uri: id ? `${writerUrl}?edit=${encodeURIComponent(id)}` : writerUrl }), [id]);
  const web = useRef<WebView<unknown>>(null);
  const topLevelUrl = useRef(source.uri);
  const [signedIn, setSignedIn] = useState<boolean>();
  const [layout, setLayout] = useState(initialLayout);
  const [legacyOwner, setLegacyOwner] = useState<string>();
  const [waiting, setWaiting] = useState(false);
  const requestNumber = useRef(0);
  const exit = useRef<{ request: number; action: NavigationAction; timer: ReturnType<typeof setTimeout> }>(undefined);

  useEffect(() => {
    setLegacyOwner(undefined);
    if (id) return;
    let active = true;
    const owners = accountId && accountId !== 'local' ? [accountId, 'local'] : ['local'];
    void Promise.all(owners.map(hasLegacyArticleDraft)).then(results => {
      if (active) setLegacyOwner(owners.find((_, index) => results[index]));
    });
    return () => { active = false; };
  }, [accountId, id]);

  useEffect(() => () => clearTimeout(exit.current?.timer), []);

  const showPane = useCallback((next: WriterPane) => {
    Keyboard.dismiss();
    web.current?.injectJavaScript(`window.rinspaceAppWriter?.show(${JSON.stringify(next)}); true;`);
  }, []);

  const settings = layout.compact && layout.pane === 'settings';
  const showNext = signedIn === true && layout.compact && !settings;
  useLayoutEffect(() => {
    navigation.setOptions({
      title: settings ? t('发布设置', 'Publish settings') : t('写文章', 'Write article'),
      headerRight: showNext ? () => (
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !layout.nextEnabled }}
          disabled={!layout.nextEnabled} testID="rinspace-writer-next" hitSlop={5}
          style={({ pressed }) => [styles.next, { backgroundColor: palette.accent, opacity: !layout.nextEnabled || pressed ? 0.45 : 1 }]}
          onPress={() => showPane('settings')}>
          <Text style={{ fontWeight: '700', color: palette.onAccent }}>{t('下一步', 'Next')}</Text>
        </Pressable>
      ) : undefined,
    });
  }, [layout.nextEnabled, navigation, palette.accent, palette.onAccent, settings, showNext, showPane]);

  function finishLeave(pending: boolean) {
    const current = exit.current;
    if (!current) return;
    clearTimeout(current.timer);
    exit.current = undefined;
    setWaiting(false);
    if (!pending) {
      navigation.dispatch(current.action);
      return;
    }
    Alert.alert(t('草稿仍在保存', 'The draft is still saving'),
      t('继续编辑，或返回并保留最近一次已保存的草稿。', 'Keep editing, or go back with the last saved draft.'), [
        { text: t('继续编辑', 'Keep editing'), style: 'cancel' },
        { text: t('返回', 'Go back'), onPress: () => navigation.dispatch(current.action) },
      ]);
  }

  usePreventRemove(signedIn === true, ({ data }) => {
    if (settings) {
      showPane('write');
      return;
    }
    if (exit.current) return;
    const request = ++requestNumber.current;
    exit.current = { request, action: data.action, timer: setTimeout(() => finishLeave(true), 13000) };
    web.current?.injectJavaScript(`window.rinspaceAppWriter?.leave(${request}); true;`);
    setWaiting(true);
  });

  function openOutside(url: string) {
    if (navigationTarget(url) === 'system') {
      void Linking.openURL(url).catch(() => Alert.alert(t('无法打开链接', 'Couldn’t open link')));
    }
  }

  return <SafeAreaView edges={['bottom', 'left', 'right']} style={[styles.screen, { backgroundColor: palette.background }]}>
    {signedIn === false && <View style={[styles.signIn, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <Text style={[styles.hint, { color: palette.text }]}>{t('登录后写文章', 'Sign in to write an article')}</Text>
      <Action label={t('登录 / 注册', 'Sign in or register')}
        onPress={() => web.current?.injectJavaScript('window.rinspaceAppWriter?.signIn(); true;')} />
    </View>}
    <WebView<unknown>
      ref={web} testID="rinspace-markdown-publisher"
      source={source}
      originWhitelist={['*']}
      mixedContentMode="never"
      allowFileAccess={false}
      domStorageEnabled
      sharedCookiesEnabled
      startInLoadingState
      renderLoading={() => <View style={styles.status}><Feedback loading message={t('正在打开写作页…', 'Opening the editor…')} /></View>}
      renderError={() => <View style={styles.status}><Feedback message={t('暂时无法加载写作页', 'Couldn’t load the editor')}
        retry={() => web.current?.reload()} /></View>}
      injectedJavaScript={writerHostScript}
      injectedJavaScriptForMainFrameOnly
      onLoadStart={({ nativeEvent }) => {
        const staysInWriter = isWriterPage(topLevelUrl.current) && isWriterPage(nativeEvent.url);
        topLevelUrl.current = nativeEvent.url;
        if (!staysInWriter) {
          setSignedIn(undefined);
          setLayout(initialLayout);
        }
      }}
      onMessage={({ nativeEvent }) => {
        const message = writerMessage(nativeEvent.url, nativeEvent.data, topLevelUrl.current);
        if (message?.type === 'session') {
          setSignedIn(message.signedIn);
          web.current?.injectJavaScript('window.rinspaceAppWriter?.mount(); true;');
        }
        if (message?.type === 'layout') setLayout(message);
        if (message?.type === 'leave' && message.request === exit.current?.request) finishLeave(message.pending);
      }}
      onNavigationStateChange={({ url }) => {
        topLevelUrl.current = url;
        if (!isWriterPage(url)) {
          setSignedIn(undefined);
          setLayout(initialLayout);
        }
      }}
      onShouldStartLoadWithRequest={request => {
        if (request.isTopFrame === false) return true;
        const target = navigationTarget(request.url);
        if (target === 'system') openOutside(request.url);
        return target === 'site';
      }}
      onOpenWindow={({ nativeEvent: { targetUrl } }) => {
        if (targetUrl.startsWith(`${siteOrigin}/`) && navigationTarget(targetUrl) === 'site') {
          navigation.push('Web', { url: targetUrl });
        } else {
          openOutside(targetUrl);
        }
      }}
    />
    {legacyOwner && <Pressable accessibilityRole="button" style={[styles.legacy, { borderColor: palette.line }]}
      onPress={() => navigation.push('ArticleEditor', { legacyOwner })}>
      <Text style={{ color: palette.accent }}>{t('打开旧版草稿', 'Open a draft from the previous editor')}</Text>
    </Pressable>}
    {waiting && <View pointerEvents="none" style={styles.saving}>
      <Feedback loading message={t('正在保存草稿…', 'Saving the draft…')} />
    </View>}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  signIn: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  hint: { flex: 1, fontSize: 14 },
  status: { ...StyleSheet.absoluteFill, justifyContent: 'center' },
  next: { minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, paddingHorizontal: 16 },
  legacy: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  saving: { position: 'absolute', bottom: 24, left: 0, right: 0, alignItems: 'center' },
});
