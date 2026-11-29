const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const config = getDefaultConfig(__dirname);
const defaultResolver = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, name, platform) => {
  const fromMathJax = context.originModulePath.replaceAll('\\', '/').includes('/node_modules/@mathjax/src/');
  let target = name;
  if (fromMathJax && name.startsWith('#default-font/')) {
    // Metro does not implement MathJax's private package imports.
    target = name.replace('#default-font/', '@mathjax/mathjax-newcm-font/mjs/');
  } else if (fromMathJax && (platform === 'android' || platform === 'ios') && name.startsWith('.') &&
      path.resolve(path.dirname(context.originModulePath), name).replaceAll('\\', '/').endsWith('/@mathjax/src/mjs/util/context.js')) {
    target = path.join(__dirname, 'src/outer/mathJaxNativeContext.ts');
  }
  return (defaultResolver || context.resolveRequest)(context, target, platform);
};

module.exports = config;
