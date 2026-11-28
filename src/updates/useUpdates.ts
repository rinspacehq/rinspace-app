import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { androidUpdate, findCandidate, releaseRepository } from './releases';
import type { AndroidUpdate } from './releases';

const day = 24 * 60 * 60 * 1000;
const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '';
const versionCode = Number(Application.nativeBuildVersion);
const previews = Constants.expoConfig?.extra?.androidReleaseChannel === 'preview';
const checkKey = `@rinspace/android-update/v1/${version}/${versionCode}/${previews ? 'preview' : 'stable'}`;
type ReleaseSnapshot = { checked: number; releases: unknown[]; metadata?: unknown };

function savedUpdate(snapshot: ReleaseSnapshot) {
  const candidate = findCandidate(snapshot.releases, version, previews);
  return candidate ? androidUpdate(candidate, snapshot.metadata, versionCode) : undefined;
}

async function json(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' }, credentials: 'omit' });
  if (!response.ok) throw new Error(`Release request failed (${response.status})`);
  return response.json();
}

export function useUpdates() {
  const [available, setAvailable] = useState<AndroidUpdate>();
  const [state, setState] = useState<'idle' | 'checking' | 'current' | 'available' | 'error'>('idle');
  const [checked, setChecked] = useState<number>();
  const active = useRef<{ controller: AbortController; manual: boolean } | null>(null);
  const enabled = Platform.OS === 'android' && /^\d+\.\d+\.\d+$/.test(version) && Number.isSafeInteger(versionCode) && versionCode > 0;

  const check = useCallback(async (manual: boolean) => {
    if (!enabled) return;
    if (active.current) {
      if (manual) {
        active.current.manual = true;
        setState('checking');
      }
      return;
    }
    const controller = new AbortController();
    const operation = { controller, manual };
    active.current = operation;
    const display = (snapshot: ReleaseSnapshot) => {
      const update = savedUpdate(snapshot);
      setAvailable(update);
      setState(update ? 'available' : 'current');
      setChecked(snapshot.checked);
    };
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!operation.manual) {
        try {
          const snapshot: ReleaseSnapshot | undefined = JSON.parse((await AsyncStorage.getItem(checkKey)) ?? 'null') ?? undefined;
          if (controller.signal.aborted) return;
          if (!operation.manual && snapshot && Number.isFinite(snapshot.checked) && snapshot.checked <= Date.now()) {
            if (Date.now() - snapshot.checked < day) {
              display(snapshot);
              return;
            }
          }
        } catch {
          // Retry against GitHub if the saved response cannot be read.
        }
      }
      if (controller.signal.aborted) return;
      if (operation.manual) setState('checking');
      timeout = setTimeout(() => controller.abort(), 12_000);
      const releases = await json(`https://api.github.com/repos/${releaseRepository}/releases?per_page=20`, controller.signal);
      const candidate = findCandidate(releases, version, previews);
      const snapshot: ReleaseSnapshot = { checked: Date.now(), releases: [] };
      if (candidate) {
        snapshot.releases = (releases as { tag_name?: string }[]).filter(item => item?.tag_name === candidate.tag);
        snapshot.metadata = await json(candidate.provenance.browser_download_url, controller.signal);
      }
      if (controller.signal.aborted) return;
      display(snapshot);
      void AsyncStorage.setItem(checkKey, JSON.stringify(snapshot)).catch(() => undefined);
    } catch {
      if (operation.manual) setState('error');
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      if (active.current === operation) active.current = null;
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const launch = setTimeout(() => void check(false), 1600);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void check(false); });
    return () => { clearTimeout(launch); subscription.remove(); active.current?.controller.abort(); };
  }, [check, enabled]);

  return { version, versionCode, enabled, available, state, checked, check };
}
