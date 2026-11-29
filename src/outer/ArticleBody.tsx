import { useMemo, useRef, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { WebView } from 'react-native-webview';

import { Feedback, t, usePalette } from '../inner/ui';
import { bodyBridge, bodyOrigin, bodyDocument, readBodyMessage } from './bodyDocument';
import { fromSite } from './api';

export { articleHTML, markdownPreview } from './articleMarkup';

export type BodyPositions = [index: number, offset: number][];

export function ArticleBody({ html, onLink, onPositions, onAnchor, onLocalJump }: {
  html: string;
  onLink: (url: string) => void;
  onPositions?: (positions: BodyPositions) => void;
  onAnchor?: (href: string) => boolean;
  onLocalJump?: (offset: number) => void;
}) {
  const palette = usePalette();
  const { fontScale } = useWindowDimensions();
  const [height, setHeight] = useState(48);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const positions = useRef<BodyPositions>([]);
  const top = useRef(0);
  const source = useMemo(() => ({
    html: bodyDocument(html, { text: palette.text, surface: palette.surface, line: palette.line, accent: palette.accent, dark: palette.dark }, fontScale),
    baseUrl: bodyOrigin,
  }), [html, palette.accent, palette.dark, palette.line, palette.surface, palette.text, fontScale]);

  function reportPositions() {
    onPositions?.(positions.current.map(([index, y]) => [index, top.current + y]));
  }

  return <View onLayout={({ nativeEvent }) => {
    top.current = nativeEvent.layout.y;
    reportPositions();
  }}>
    {failed ? <Feedback message={t('暂时无法显示正文', 'Couldn’t display the text')}
      retry={() => { setFailed(false); setAttempt(value => value + 1); }} /> :
      <WebView key={attempt} source={source} originWhitelist={['*']}
        containerStyle={{ height, flex: 0 }} style={{ backgroundColor: palette.surface }}
        testID="rinspace-published-body" scrollEnabled={false} overScrollMode="never" bounces={false}
        scalesPageToFit={false} automaticallyAdjustContentInsets={false} textZoom={100}
        allowFileAccess={false} domStorageEnabled={false} mixedContentMode="never"
        setSupportMultipleWindows={false} thirdPartyCookiesEnabled={false} sharedCookiesEnabled={false}
        javaScriptCanOpenWindowsAutomatically={false}
        onShouldStartLoadWithRequest={({ url }) => url === bodyOrigin || url === 'about:blank'}
        onError={() => setFailed(true)} onRenderProcessGone={() => setFailed(true)}
        onContentProcessDidTerminate={() => setFailed(true)}
        injectedJavaScript={bodyBridge} injectedJavaScriptForMainFrameOnly
        onMessage={({ nativeEvent }) => {
          if (nativeEvent.url !== bodyOrigin && nativeEvent.url !== 'about:blank') return;
          const message = readBodyMessage(nativeEvent.data);
          if (message?.kind === 'layout') {
            setHeight(Math.max(1, Math.ceil(message.height) + 1));
            positions.current = message.headings;
            reportPositions();
          } else if (message?.kind === 'link') {
            if (message.href.startsWith('#')) {
              if (!onAnchor?.(message.href) && message.anchor !== undefined) onLocalJump?.(top.current + message.anchor);
              return;
            }
            const url = fromSite(message.href);
            if (url) onLink(url);
          }
        }} />}
  </View>;
}
