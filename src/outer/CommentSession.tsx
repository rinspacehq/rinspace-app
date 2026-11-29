import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { ApiError } from '../inner/api';
import { commentSessionDocument, commentSessionScript } from './commentApi';
import type { CommentRequest } from './commentApi';

type PendingResponse = (status: number, payload?: unknown) => void;

export function useCommentSession() {
  const web = useRef<WebView<unknown>>(null);
  const pending = useRef(new Map<string, PendingResponse>());
  const loaded = useRef(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  const call = useCallback(<T,>(operation: CommentRequest): Promise<T> => {
    const transport = web.current;
    if (!loaded.current || !transport) return Promise.reject(new ApiError(0));
    const id = Crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => finish(0), 14_000);
      const finish: PendingResponse = (status, payload) => {
        clearTimeout(timeout);
        pending.current.delete(id);
        if (status >= 200 && status < 300) resolve(payload as T);
        else reject(new ApiError(status));
      };
      pending.current.set(id, finish);
      transport.injectJavaScript(commentSessionScript(id, operation));
    });
  }, []);

  function fail() {
    for (const finish of pending.current.values()) finish(0);
    loaded.current = false;
    setReady(false);
    setFailed(true);
  }

  useEffect(() => () => {
    for (const finish of pending.current.values()) finish(0);
  }, []);

  const browser = <View style={styles.hidden} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
    <WebView<unknown> key={attempt} ref={web} source={{ uri: commentSessionDocument }} originWhitelist={['*']}
      onShouldStartLoadWithRequest={({ url }) => url === commentSessionDocument}
      allowFileAccess={false} mixedContentMode="never" thirdPartyCookiesEnabled={false}
      setSupportMultipleWindows={false} javaScriptCanOpenWindowsAutomatically={false}
      onLoad={({ nativeEvent }) => {
        if (nativeEvent.url === commentSessionDocument) {
          loaded.current = true;
          setReady(true);
        }
      }}
      onError={fail} onHttpError={fail} onContentProcessDidTerminate={fail} onRenderProcessGone={fail}
      onMessage={({ nativeEvent }) => {
        if (nativeEvent.url !== commentSessionDocument) return;
        try {
          const { id, status, payload } = JSON.parse(nativeEvent.data);
          if (typeof id === 'string' && Number.isInteger(status)) pending.current.get(id)?.(status, payload);
        } catch {
          // Ignore messages outside the request-response protocol.
        }
      }} />
  </View>;

  return { browser, ready, failed, call, retry: () => { setFailed(false); setAttempt(value => value + 1); } };
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
