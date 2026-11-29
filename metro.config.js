const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const defaultResolver = config.resolver.resolveRequest;

// MathJax's private package import is understood by Node but not Metro.
config.resolver.resolveRequest = (context, name, platform) => {
  const fromMathJax = context.originModulePath.replaceAll('\\', '/').includes('/node_modules/@mathjax/src/');
  const target = fromMathJax && name.startsWith('#default-font/')
    ? name.replace('#default-font/', '@mathjax/mathjax-newcm-font/mjs/')
    : name;
  return (defaultResolver || context.resolveRequest)(context, target, platform);
};

module.exports = config;
