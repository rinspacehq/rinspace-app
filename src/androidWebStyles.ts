import { siteOrigin } from './navigation.ts';

// Android WebView reserves extra room for the native select indicator.
const homeSortWidth = `
  @media (max-width: 640px) {
    html[lang|="en"] #feed select.home-mobile-mode-select {
      inline-size: min(42vw, calc(11ch + 3rem));
    }
  }
`;

export const androidWebStyleScript = `
  (() => {
    if (window !== window.top || location.origin !== ${JSON.stringify(siteOrigin)}) return;
    if (document.getElementById('rinspace-app-android-style')) return;
    const style = document.createElement('style');
    style.id = 'rinspace-app-android-style';
    style.textContent = ${JSON.stringify(homeSortWidth)};
    document.head.append(style);
  })(); true;
`;
