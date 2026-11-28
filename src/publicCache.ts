import AsyncStorage from '@react-native-async-storage/async-storage';

const storageKey = '@rinspace/public-content/v1';
const maxEntries = 12;
const maxEntryLength = 470_000;
const maxStoredLength = 550_000;
const maxAge = 7 * 24 * 60 * 60 * 1000;
type CacheEntry = { key: string; saved: number; value: string };
let writing = Promise.resolve();

async function entries(): Promise<CacheEntry[]> {
  try {
    const value: unknown = JSON.parse((await AsyncStorage.getItem(storageKey)) ?? '[]');
    return Array.isArray(value) ? value.filter(item => typeof item?.value === 'string' && typeof item?.key === 'string'
      && typeof item?.saved === 'number' && Date.now() - item.saved <= maxAge) : [];
  } catch {
    return [];
  }
}

export async function readPublicCache<T>(key: string): Promise<T | undefined> {
  const value = (await entries()).find(entry => entry.key === key)?.value;
  try {
    return value === undefined ? undefined : JSON.parse(value) as T;
  } catch {
    return undefined;
  }
}

export function writePublicCache(key: string, data?: unknown) {
  writing = writing.then(async () => {
    const next = (await entries()).filter(entry => entry.key !== key);
    const value = data === undefined ? undefined : JSON.stringify(data);
    if (value && value.length <= maxEntryLength) next.unshift({ key, saved: Date.now(), value });
    const retained = next.slice(0, maxEntries);
    let encoded = JSON.stringify(retained);
    while (encoded.length > maxStoredLength && retained.length) {
      retained.pop();
      encoded = JSON.stringify(retained);
    }
    await AsyncStorage.setItem(storageKey, encoded);
  }).catch(() => undefined);
  return writing;
}
