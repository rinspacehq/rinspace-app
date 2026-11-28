import { siteOrigin } from './navigation.ts';

export interface DrawerAccount {
  name: string;
  avatar?: string;
  handle?: string;
  profilePath: string;
  language: 'zh' | 'en';
  dark: boolean;
}

const messageType = 'rinspace.account.open';
const triggerSelector = 'header.rin-topbar-shell[data-session-state="authenticated"]' +
  ':is([data-topbar-layout="compact"], [data-topbar-layout="minimal"]) .account-menu-trigger';

export function accountFromMessage(url: string, data: string, allowEdgeSwipe = false): DrawerAccount | null {
  try {
    const source = new URL(url);
    if (source.origin !== siteOrigin || source.protocol !== 'https:' || source.username || source.password) return null;
    if (data.length > 100_000) return null;

    const value = JSON.parse(data);
    if (value?.type !== messageType || typeof value.name !== 'string' || !value.name.trim()) return null;
    if (value.edgeSwipe === true && !allowEdgeSwipe) return null;
    const handle = typeof value.handle === 'string' && /^[a-z0-9_]{1,80}$/i.test(value.handle) ? value.handle : undefined;
    if (value.world !== 'outer' && (value.world !== 'inner' || !handle)) return null;

    const avatar = typeof value.avatar === 'string' &&
      (/^https:\/\/[^\s]+$/.test(value.avatar) || /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(value.avatar))
      ? value.avatar : undefined;
    return {
      name: value.name.trim().slice(0, 120),
      avatar,
      handle: value.world === 'inner' ? handle : undefined,
      profilePath: value.world === 'inner' ? `/@${handle}?world=inner` : '/me',
      language: value.language === 'zh' ? 'zh' : 'en',
      dark: value.dark === true,
    };
  } catch {
    return null;
  }
}

export function accountDrawerScript(allowEdgeSwipe: boolean) {
  return `
    (() => {
      if (window !== window.top || location.origin !== ${JSON.stringify(siteOrigin)} || window.rinspaceAppAccountDrawer) return;

      const selector = ${JSON.stringify(triggerSelector)};
      const bridge = window.ReactNativeWebView;
      if (typeof bridge?.postMessage !== 'function') return;

      let openingWebMenu = false;
      const currentTrigger = () => document.querySelector(selector);

      function openDrawer(trigger, edgeSwipe = false) {
        const detail = trigger.closest('details.account-menu');
        const profile = detail?.querySelector('a[role="menuitem"][href*="/@"]');
        const handle = profile?.pathname.match(/^\\/@([a-z0-9_]{1,80})$/i)?.[1];
        const name = trigger.querySelector('.avatar-name-text')?.textContent?.trim();
        if (!name || (detail && !handle)) return false;

        const image = trigger.querySelector('.avatar-name-mark img');
        const source = image?.currentSrc || image?.src || '';
        const root = document.documentElement;
        bridge.postMessage(JSON.stringify({
          type: ${JSON.stringify(messageType)},
          world: detail ? 'inner' : 'outer',
          name: name.slice(0, 120),
          handle,
          edgeSwipe,
          avatar: source.length < 96_000 ? source : '',
          language: root.lang.toLowerCase().startsWith('zh') ? 'zh' : 'en',
          dark: (root.dataset.theme || root.dataset.colorScheme || root.style.colorScheme) === 'dark',
        }));
        return true;
      }

      function triggerForEvent(event) {
        return openingWebMenu ? null : event.target?.closest?.(selector);
      }

      function handleClick(event) {
        const trigger = triggerForEvent(event);
        if (!trigger || !openDrawer(trigger)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      }

      document.addEventListener('pointerdown', (event) => {
        const trigger = triggerForEvent(event);
        if (event.button === 0 && trigger?.querySelector('.avatar-name-text')?.textContent?.trim()) event.stopImmediatePropagation();
      }, true);
      document.addEventListener('click', handleClick, true);
      document.addEventListener('keydown', (event) => {
        if (['Enter', ' ', 'ArrowDown'].includes(event.key) && !event.repeat) handleClick(event);
      }, true);

      if (${allowEdgeSwipe}) {
        let start;
        document.addEventListener('touchstart', (event) => {
          start = undefined;
          if (event.touches.length !== 1 || location.pathname !== '/explore' ||
              new URLSearchParams(location.search).get('world') !== 'inner' ||
              event.target.closest?.('a, button, summary, input, textarea, select, img, video, [contenteditable], [role="dialog"], [role="tablist"]')) return;
          const touch = event.touches[0];
          if (touch.clientX >= window.innerWidth - 24) start = { x: touch.clientX, y: touch.clientY };
        }, { passive: true });
        document.addEventListener('touchcancel', () => { start = undefined; }, { passive: true });
        document.addEventListener('touchend', (event) => {
          const end = event.changedTouches[0];
          const trigger = currentTrigger();
          if (start && end && trigger && event.touches.length === 0 &&
              start.x - end.clientX >= 64 && Math.abs(end.clientY - start.y) <= 36) openDrawer(trigger, true);
          start = undefined;
        }, { passive: true });
      }

      function signOutUnavailable() {
        const chinese = document.documentElement.lang.toLowerCase().startsWith('zh');
        window.alert(chinese ? '暂时无法退出登录，请重试。' : 'Couldn’t sign out. Please try again.');
      }

      function signOut() {
        const trigger = currentTrigger();
        if (!trigger) return;

        if (trigger.matches('summary')) {
          const action = trigger.closest('details.account-menu')?.querySelector('button[role="menuitem"]:not(:disabled)');
          if (action) action.click();
          else signOutUnavailable();
          return;
        }

        const useAccountAction = () => {
          const menu = document.getElementById(trigger.getAttribute('aria-controls') || '');
          if (menu?.getAttribute('role') !== 'menu') return;
          const actions = [...menu.querySelectorAll('[role="menuitem"]')].filter(item => !item.matches('a, [aria-disabled="true"], :disabled') && !item.querySelector('a'));
          if (actions.length !== 1) return;
          observer.disconnect();
          window.clearTimeout(timeout);
          actions[0].click();
        };
        const observer = new MutationObserver(useAccountAction);
        observer.observe(document.body, { childList: true, subtree: true });
        const timeout = window.setTimeout(() => {
          observer.disconnect();
          document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
          signOutUnavailable();
        }, 1000);

        openingWebMenu = true;
        try {
          trigger.focus({ preventScroll: true });
          trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        } finally {
          openingWebMenu = false;
        }
        useAccountAction();
      }

      window.rinspaceAppAccountDrawer = {
        focusTrigger: () => currentTrigger()?.focus({ preventScroll: true }),
        signOut,
      };
    })(); true;
  `;
}
