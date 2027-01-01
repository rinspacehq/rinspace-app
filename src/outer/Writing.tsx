import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePreventRemove } from '@react-navigation/native';
import type { NavigationAction } from '@react-navigation/native';
import * as Crypto from 'expo-crypto';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Image, Keyboard, Linking, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import type { Routes, StackNav } from '../inner/Screen';
import { request } from '../inner/api';
import { Action, Feedback, IconButton, t, usePalette } from '../inner/ui';
import { navigationTarget, siteOrigin } from '../navigation';
import type { useOuterSession } from './auth';
import { editorEvent, matchesProject, opaque, saveScript, sessionDocument, sessionMarker, sessionScript } from './editorBridge';
import { checkpoint, createWork, creationKey, projectUrl } from './writing';
import type { WritingTarget } from './writing';

type Props = { navigation: StackNav; auth: ReturnType<typeof useOuterSession>; params: Routes['Writing'] };
const sessionSource = { uri: sessionDocument };
const guarded = {
  originWhitelist: ['*'], allowFileAccess: false, mixedContentMode: 'never' as const,
  thirdPartyCookiesEnabled: false, javaScriptCanOpenWindowsAutomatically: false, domStorageEnabled: true,
};

// Only mount the same-origin logout view if this installation has used the editor.
export function useEditorLogout() {
  const [job, setJob] = useState<{ actor: string; channel: string }>();
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; finish: (ok: boolean) => void }>(undefined);
  const finish = (ok: boolean) => {
    const current = pending.current;
    if (!current) return;
    pending.current = undefined;
    clearTimeout(current.timer);
    setJob(undefined);
    current.finish(ok);
  };
  async function end(actor: string) {
    try {
      if (await AsyncStorage.getItem(sessionMarker) !== actor) return true;
      if (pending.current) return false;
      const ok = await new Promise<boolean>(resolve => {
        pending.current = { timer: setTimeout(() => finish(false), 23000), finish: resolve };
        setJob({ actor, channel: Crypto.randomUUID() });
      });
      if (ok) await AsyncStorage.removeItem(sessionMarker);
      return ok;
    } catch { return false; }
  }
  const browser = job && <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <WebView {...guarded} source={sessionSource} injectedJavaScript={sessionScript({ ...job, action: 'logout' })}
      injectedJavaScriptForMainFrameOnly onShouldStartLoadWithRequest={({ url }) => url === sessionDocument}
      onError={() => finish(false)} onMessage={({ nativeEvent: e }) => {
        const event = editorEvent(e.url, sessionDocument, e.data, job.channel, job.actor);
        if (event) finish(event.type === 'ended');
      }} />
  </View>;
  return { end, browser };
}

export function Writing(props: Props) {
  const [attempt, setAttempt] = useState(0);
  // The WebView renderer may be killed after the creation checkpoint was
  // consumed. Retrying this screen must reopen that work, never a second draft.
  const [opened, remember] = useState(props.params.target);
  const [actor] = useState(props.auth.user?.id);
  const [sid] = useState(props.auth.getSessionId);
  if (!actor || !sid || actor !== props.auth.user?.id || sid !== props.auth.getSessionId()) {
    return <SafeAreaView style={styles.center}>
      <Feedback message={t('账号已变更，请重新打开作品', 'Account changed. Reopen your work.')} />
      <Action label={t('返回', 'Back')} onPress={props.navigation.goBack} />
    </SafeAreaView>;
  }
  return <Writer key={attempt} {...props} params={opened ? { target: opened } : props.params}
    remember={remember} actor={actor} sid={sid} retry={() => setAttempt(a => a + 1)} />;
}

function Writer({ navigation, auth, params, actor, sid, retry, remember }: Props & {
  actor: string; sid: string; retry: () => void; remember: (work: WritingTarget) => void;
}) {
  const palette = usePalette();
  const web = useRef<WebView<unknown>>(null);
  const [channel] = useState(() => Crypto.randomUUID());
  const [illustration] = useState(() => 1 + Math.floor(Math.random() * 3));
  const [target, setTarget] = useState<WritingTarget>();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [published, setPublished] = useState(false);
  const [diverged, setDiverged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [state, setState] = useState<'local' | 'synced' | 'failed'>();
  const top = useRef(sessionDocument);
  const opening = useRef(false);
  const issued = useRef(false);
  const acknowledged = useRef(false);
  const draftKey = useRef<string | undefined>(undefined);
  const sequence = useRef(0);
  const exiting = useRef<{ request: number; action: NavigationAction; timer: ReturnType<typeof setTimeout> }>(undefined);
  const controller = useRef(new AbortController());
  const source = useMemo(() => target ? { uri: projectUrl(target, channel) } : sessionSource, [channel, target]);
  const key = params.choice && checkpoint(actor, params.choice);
  const failed = () => {
    if (!controller.current.signal.aborted && !acknowledged.current) setError(t('暂时无法打开作品', 'Could not open this work'));
  };
  const terminated = () => {
    setReady(false);
    setError(t('编辑器已关闭，可从本机最近一次保存恢复', 'The editor closed. Reopen the latest local save.'));
  };
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(failed, target ? 60000 : 85000);
    return () => clearTimeout(timer);
  }, [target, ready]);
  useEffect(() => {
    if (controller.current.signal.aborted) controller.current = new AbortController();
    const current = controller.current;
    return () => {
      current.abort();
      clearTimeout(exiting.current?.timer);
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    const listener = AppState.addEventListener('change', status => {
      if (status !== 'active' && !exiting.current) web.current?.injectJavaScript(saveScript(channel, ++sequence.current, false));
    });
    return () => listener.remove();
  }, [ready, channel]);

  async function call<T>(path: string, body?: object) {
    const { signal } = controller.current;
    const token = await auth.getToken();
    if (!token || auth.getSessionId() !== sid || signal.aborted) throw new Error('Session changed');
    return request<T>(path, { signal, redirect: 'error', ...(body && {
      method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
    }) }, token);
  }

  function stopExit(result: 'local' | 'synced' | 'failed' | 'busy') {
    const exit = exiting.current;
    if (!exit) return;
    exiting.current = undefined;
    clearTimeout(exit.timer);
    setSaving(false);
    if (result === 'synced') return navigation.dispatch(exit.action);
    const local = result === 'local';
    const message = local ? t('已保存到本机，尚未同步到云端。', 'Saved on this device. Cloud sync is pending.')
      : result === 'busy' ? t('正在处理作品，请稍后再返回。', 'This work is busy. Please try again shortly.')
        : t('尚未确认保存，请检查后重试。', 'Save not confirmed. Check the editor and try again.');
    Alert.alert(t('保存进度', 'Saving changes'), message, [
      { text: t('继续写作', 'Keep writing'), style: 'cancel' },
      ...(result === 'busy' ? [] : [{
        text: local ? t('返回', 'Back') : t('放弃未保存的更改', 'Discard unsaved changes'),
        style: local ? 'default' as const : 'destructive' as const, onPress: () => navigation.dispatch(exit.action),
      }]),
    ]);
  }

  usePreventRemove(ready && !error, ({ data }) => {
    if (exiting.current) return;
    Keyboard.dismiss();
    const request = ++sequence.current;
    exiting.current = { request, action: data.action, timer: setTimeout(() => stopExit('failed'), 24000) };
    setSaving(true);
    web.current?.injectJavaScript(saveScript(channel, request, true));
  });

  async function message(url: string, data: string) {
    const { signal } = controller.current;
    const event = editorEvent(url, top.current, data, channel, actor, target);
    if (!event || signal.aborted || error || sid !== auth.getSessionId()) return;
    switch (event.type) {
      case 'failed': return failed();
      case 'invalid':
        setReady(false);
        return setError(t('账号或作品已变更，请重新打开', 'Account or work changed. Please reopen.'));
      case 'binding': {
        if (issued.current || opening.current) return;
        issued.current = true;
        const binding = event.binding;
        const { ticket } = await call<{ ticket: string }>('/api/identity/v1/editor-session/issue', { binding });
        if (signal.aborted || top.current !== sessionDocument || sid !== auth.getSessionId() || !opaque.test(ticket)) return failed();
        await AsyncStorage.setItem(sessionMarker, actor);
        web.current?.injectJavaScript(sessionScript({ action: 'open', actor, channel, ticket, binding }));
        return;
      }
      case 'session': {
        if (opening.current) return;
        if (event.actor !== actor) {
          Alert.alert(t('网页与 App 登录了不同账号', 'Different web account'), t('退出本机的网页账号，使用当前 App 账号写作？', 'Sign out of the web account on this device and use this app account?'), [
            { text: t('取消', 'Cancel'), onPress: navigation.goBack, style: 'cancel' },
            { text: t('切换账号', 'Switch account'), onPress: () => {
              issued.current = false;
              web.current?.injectJavaScript(sessionScript({ action: 'switch', actor: event.actor, channel }));
            } },
          ]);
          return;
        }
        opening.current = true;
        let work = params.target;
        if (params.choice && key) {
          const value = await creationKey(AsyncStorage, key, () => Crypto.randomUUID());
          draftKey.current = value;
          work = await createWork(call, params.choice, value, ms => new Promise(resolve => setTimeout(resolve, ms)));
        }
        if (!work || signal.aborted || sid !== auth.getSessionId()) return;
        setTarget(work);
        return;
      }
      case 'ready':
        if (acknowledged.current) return;
        if (key && draftKey.current && (await AsyncStorage.getItem(key)) === draftKey.current) await AsyncStorage.removeItem(key);
        if (signal.aborted) return;
        if (target) remember({ kind: target.kind, id: target.id });
        acknowledged.current = true;
        setReady(true);
        return;
      case 'diverged': setDiverged(true); return;
      case 'editing': setPublished(false); setState(undefined); return;
      case 'published': setPublished(true); setDiverged(false); setState(undefined); return;
      case 'back': return navigation.goBack();
      case 'saved':
        if (event.request === sequence.current && event.state !== 'busy') setState(event.state);
        if (exiting.current?.request === event.request) stopExit(event.state);
    }
  }

  const status = saving ? t('正在保存', 'Saving') : published ? t('已发布', 'Published') :
    diverged ? t('云端有更新，请在 Git 中同步', 'Remote changes · Sync in Git') : state === 'failed' ? t('保存失败', 'Save failed') : state === 'local' ? t('仅本机', 'On device') :
      state === 'synced' ? t('已同步', 'Synced') : '';
  return <SafeAreaView style={[styles.screen, { backgroundColor: palette.surface }]}>
    <View style={styles.bar}>
      <IconButton name="arrow-left" label={t('返回', 'Back')} onPress={navigation.goBack} disabled={saving} />
      <Text style={{ color: palette.text, fontWeight: '600' }}>{(target?.kind ?? params.choice?.kind ?? params.target?.kind) === 'book' ? t('写书', 'Write book') : t('写文章', 'Write article')}</Text>
      <Text accessibilityLiveRegion="polite" numberOfLines={2} style={{ flexShrink: 1, color: palette.secondary, fontSize: 13 }}>{status}</Text>
      {published && target && <Action label={t('查看', 'View')} onPress={() => navigation.replace('Article', { id: target.id })} />}
    </View>
    <View style={styles.screen}>
      {error ? <Feedback message={error} retry={retry} /> : <>
        <WebView<unknown> {...guarded} ref={web} source={source} testID="rinspace-texlyre"
          injectedJavaScriptForMainFrameOnly
          injectedJavaScript={target ? undefined : sessionScript({ action: 'open', actor, channel })}
          onShouldStartLoadWithRequest={r => {
            if (r.isTopFrame === false) return true;
            if (!target) return r.url === sessionDocument;
            return matchesProject(r.url, target, channel);
          }}
          onOpenWindow={({ nativeEvent: e }) => {
            if (navigationTarget(e.targetUrl) === 'system') void Linking.openURL(e.targetUrl).catch(() => undefined);
          }}
          onLoadStart={({ nativeEvent: e }) => { top.current = e.url; }}
          onNavigationStateChange={({ url }) => { top.current = url; }}
          onMessage={({ nativeEvent: e }) => { void message(e.url, e.data).catch(failed); }}
          onError={terminated} onContentProcessDidTerminate={terminated} onRenderProcessGone={terminated} />
        {!ready && <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: palette.surface }]}>
          <Image style={styles.rin} source={{ uri: siteOrigin + '/assets/rin-praying/a' + illustration + '.webp' }} />
          <Text accessibilityLiveRegion="polite" style={{ color: palette.accent }}>{t('琳祈愿中…', 'Opening TeXlyre…')}</Text>
        </View>}
        {saving && <View style={[StyleSheet.absoluteFill, styles.scrim]} />}
      </>}
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  bar: { flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44, paddingHorizontal: 8 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  rin: { width: 132, height: 132 },
  scrim: { backgroundColor: 'rgba(80,95,110,0.1)' },
});
