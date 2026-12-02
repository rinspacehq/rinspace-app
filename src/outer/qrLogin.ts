import { siteOrigin } from '../navigation.ts';

const loginPrefix = `${siteOrigin}/#app-login=`;

export function qrLoginCode(value: string) {
  if (!value.startsWith(loginPrefix)) return undefined;
  const code = value.slice(loginPrefix.length);
  return code.length === 43 && /^[A-Za-z0-9_-]{43}$/.test(code) ? code : undefined;
}
