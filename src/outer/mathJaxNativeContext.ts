// React Native exposes a window alias without the browser DOM or navigator fields.
// MathJax's lite adaptor only needs its headless runtime context.
export const hasWindow = false;
export const isCJS = false;
export const context = {
  window: null,
  document: null,
  os: 'Unix',
  path: (file: string) => file,
};
