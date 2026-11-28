export const siteOrigin = 'https://rinspace.com';
export const startUrl = `${siteOrigin}/explore?world=inner`;

export function navigationTarget(rawUrl: string) {
  if (rawUrl === 'about:blank') return 'site';

  try {
    const url = new URL(rawUrl);
    if (url.username || url.password) return 'blocked';
    if (url.origin === siteOrigin && (url.protocol === 'https:' || url.protocol === 'blob:')) return 'site';
    if (url.protocol === 'https:' || url.protocol === 'mailto:' || url.protocol === 'tel:') return 'system';
  } catch {
    return 'blocked';
  }
  return 'blocked';
}
