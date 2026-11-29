import { siteOrigin } from '../navigation.ts';
import { writerStyles } from './writerStyles.ts';

const writerPath = '/write/markdown';
export const writerUrl = new URL(writerPath, siteOrigin).href;
export type WriterPane = 'write' | 'settings';

export function isWriterPage(url: string) {
  try {
    const source = new URL(url);
    return source.origin === siteOrigin && source.pathname === writerPath && !source.username && !source.password;
  } catch {
    return false;
  }
}

type WriterMessage =
  | { type: 'session'; signedIn: boolean }
  | { type: 'layout'; compact: boolean; nextEnabled: boolean; pane: WriterPane }
  | { type: 'leave'; request: number; pending: boolean };

export function writerMessage(sender: string, data: string, topLevelUrl: string): WriterMessage | undefined {
  if (data.length > 160 || !isWriterPage(topLevelUrl)) return;
  // Android's WebMessageListener reports the source origin. WKWebView and
  // older Android WebViews report the complete frame URL.
  if (sender !== siteOrigin && sender !== `${siteOrigin}/` && !isWriterPage(sender)) return;
  try {
    const message = JSON.parse(data);
    if (message?.type === 'session' && typeof message.signedIn === 'boolean') return message;
    if (message?.type === 'layout' && typeof message.compact === 'boolean' && typeof message.nextEnabled === 'boolean' &&
      (message.pane === 'write' || message.pane === 'settings')) return message;
    if (message?.type === 'leave' && Number.isSafeInteger(message.request) && typeof message.pending === 'boolean') return message;
  } catch {
    // Ignore messages that do not belong to the writing page.
  }
}

export const writerHostScript = `
  (() => {
    if (window !== window.top || location.origin !== ${JSON.stringify(siteOrigin)} || window.rinspaceAppWriter) return;
    const bridge = window.ReactNativeWebView;
    if (!bridge) return;

    const path = ${JSON.stringify(writerPath)};
    const root = document.documentElement;
    const style = document.createElement('style');
    style.textContent = ${JSON.stringify(writerStyles)};
    document.head.append(style);
    const narrow = window.matchMedia('(max-width: 640px)');
    let session;
    let writer;
    let pane = 'write';
    let writeScroll = 0;
    let lastLayout;
    let mounted = false;
    let loginRequested = false;
    let leaveTimer;
    let lastInteraction = 0;

    function applyPresentation() {
      if (!mounted || !writer) return;
      const action = writer.querySelector('.writer-save-button.primary-button');
      const compact = narrow.matches && Boolean(action && writer.querySelector('.writer-title-field input'));
      root.dataset.rinspaceAppWriter = session ? 'member' : 'guest';
      if (compact) {
        root.dataset.rinspaceWriterPane = pane;
      } else {
        pane = 'write';
        delete root.dataset.rinspaceWriterPane;
      }
      writer.inert = !session;
      const layout = JSON.stringify({ type: 'layout', compact, nextEnabled: compact && session && !action.disabled, pane });
      if (layout !== lastLayout) {
        lastLayout = layout;
        bridge.postMessage(layout);
      }
    }

    function alignToolbar() {
      const viewport = window.visualViewport;
      if (!viewport) return;
      const offset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      root.style.setProperty('--rinspace-writer-viewport-bottom', offset + 'px');
    }

    function update() {
      const page = location.pathname === path ? document.querySelector('main.markdown-writer-shell') : null;
      const state = page && document.querySelector('header.rin-topbar-shell')?.dataset.sessionState;
      if (!state || state === 'restoring') {
        if (writer) writer.inert = false;
        writer = undefined;
        session = undefined;
        delete root.dataset.rinspaceAppWriter;
        delete root.dataset.rinspaceWriterPane;
        lastLayout = undefined;
        return;
      }
      const signedIn = state === 'authenticated';
      if (signedIn && loginRequested) {
        // The writer reads its account and selects the draft namespace at mount.
        loginRequested = false;
        location.reload();
        return;
      }
      if (session === signedIn && writer === page) {
        applyPresentation();
        return;
      }
      writer = page;
      session = signedIn;
      applyPresentation();
      bridge.postMessage(JSON.stringify({ type: 'session', signedIn }));
    }

    const rememberInteraction = event => {
      if (session && writer?.contains(event.target)) lastInteraction = Date.now();
    };
    document.addEventListener('input', rememberInteraction, true);
    document.addEventListener('click', rememberInteraction, true);
    new MutationObserver(update).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-session-state', 'disabled'] });
    window.addEventListener('popstate', update);
    narrow.addEventListener('change', applyPresentation);
    window.visualViewport?.addEventListener('resize', alignToolbar);
    window.visualViewport?.addEventListener('scroll', alignToolbar);
    alignToolbar();

    window.rinspaceAppWriter = {
      mount() {
        mounted = true;
        applyPresentation();
      },
      show(next) {
        if (!writer || !session || !root.dataset.rinspaceWriterPane || next === pane) return;
        if (next === 'settings') writeScroll = window.scrollY;
        document.activeElement?.blur();
        pane = next;
        applyPresentation();
        requestAnimationFrame(() => window.scrollTo(0, next === 'settings' ? 0 : writeScroll));
      },
      signIn() {
        if (location.pathname !== path || session !== false) return;
        loginRequested = true;
        window.dispatchEvent(new Event('rinspace:auth-dialog-request'));
      },
      leave(request) {
        clearTimeout(leaveTimer);
        const deadline = Date.now() + 12000;
        function check() {
          // Milkdown publishes document changes after a 200 ms debounce.
          // Allow the last edit to reach the web writer before checking its autosave guard.
          const pending = location.pathname === path && lastInteraction > 0 &&
            (Date.now() - lastInteraction < 300 ||
              !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
          if (pending && Date.now() < deadline) {
            leaveTimer = setTimeout(check, 200);
            return;
          }
          bridge.postMessage(JSON.stringify({ type: 'leave', request, pending }));
        }
        check();
      },
    };
    update();
  })(); true;
`;
