import { siteOrigin } from '../navigation.ts';

const writerPath = '/write/markdown';
export const writerUrl = new URL(writerPath, siteOrigin).href;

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
  | { type: 'leave'; request: number; pending: boolean };

export function writerMessage(sender: string, data: string, topLevelUrl: string): WriterMessage | undefined {
  if (data.length > 160 || !isWriterPage(topLevelUrl)) return;
  // Android's WebMessageListener reports the source origin. WKWebView and
  // older Android WebViews report the complete frame URL.
  if (sender !== siteOrigin && sender !== `${siteOrigin}/` && !isWriterPage(sender)) return;
  try {
    const message = JSON.parse(data);
    if (message?.type === 'session' && typeof message.signedIn === 'boolean') return message;
    if (message?.type === 'leave' && Number.isSafeInteger(message.request) && typeof message.pending === 'boolean') return message;
  } catch {
    // Ignore messages that do not belong to the writing page.
  }
}

const writerCss = `
  html[data-rinspace-app-writer] header.rin-topbar-shell {
    display: none;
  }
  html[data-rinspace-app-writer="guest"] .markdown-writer-shell {
    pointer-events: none;
  }
  @media (max-width: 640px) {
    html[data-rinspace-app-writer] .markdown-writer-shell .milkdown .ProseMirror {
      padding-inline: clamp(16px, 5vw, 32px);
    }
  }
`;

export const writerHostScript = `
  (() => {
    if (window !== window.top || location.origin !== ${JSON.stringify(siteOrigin)} || window.rinspaceAppWriter) return;
    const bridge = window.ReactNativeWebView;
    if (!bridge) return;

    const path = ${JSON.stringify(writerPath)};
    const root = document.documentElement;
    const style = document.createElement('style');
    style.textContent = ${JSON.stringify(writerCss)};
    document.head.append(style);
    let session;
    let writer;
    let mounted = false;
    let loginRequested = false;
    let leaveTimer;
    let lastInteraction = 0;

    function applyPresentation() {
      if (!mounted || !writer) return;
      root.dataset.rinspaceAppWriter = session ? 'member' : 'guest';
      writer.inert = !session;
    }

    function update() {
      const page = location.pathname === path ? document.querySelector('main.markdown-writer-shell') : null;
      const state = page && document.querySelector('header.rin-topbar-shell')?.dataset.sessionState;
      if (!state || state === 'restoring') {
        if (writer) writer.inert = false;
        writer = undefined;
        session = undefined;
        delete root.dataset.rinspaceAppWriter;
        return;
      }
      const signedIn = state === 'authenticated';
      if (signedIn && loginRequested) {
        // The writer reads its account and selects the draft namespace at mount.
        loginRequested = false;
        location.reload();
        return;
      }
      if (session === signedIn && writer === page) return;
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
    new MutationObserver(update).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-session-state'] });
    window.addEventListener('popstate', update);

    window.rinspaceAppWriter = {
      mount() {
        mounted = true;
        applyPresentation();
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
