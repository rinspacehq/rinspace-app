import { useCallback, useEffect, useRef, useState } from 'react';

import { outerAccountProfile } from './api';
import type { OuterAccountProfile } from './api';

export function useOuterProfile(accountId?: string, token?: string) {
  const [record, setRecord] = useState<OuterAccountProfile>();
  const [state, setState] = useState<{ id: string; phase: 'loading' | 'failed' }>();
  const running = useRef<AbortController | undefined>(undefined);
  const reload = useCallback(async () => {
    if (!accountId || !token) return;
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setState({ id: accountId, phase: 'loading' });
    try {
      const profile = await outerAccountProfile(token, controller.signal);
      if (!profile || profile.id !== accountId) throw new Error('Unexpected profile');
      if (!controller.signal.aborted) {
        setRecord(profile);
        setState(undefined);
      }
    } catch {
      if (!controller.signal.aborted) setState({ id: accountId, phase: 'failed' });
    } finally {
      if (running.current === controller) running.current = undefined;
    }
  }, [accountId, token]);

  useEffect(() => {
    if (accountId) void reload();
    else { setRecord(undefined); setState(undefined); }
    return () => running.current?.abort();
  }, [accountId, reload]);

  const accept = (profile: OuterAccountProfile) => {
    if (profile.id !== accountId) return;
    running.current?.abort();
    setRecord(profile);
    setState(undefined);
  };

  return { profile: record?.id === accountId ? record : undefined,
    state: state?.id === accountId ? state?.phase : undefined, reload, accept };
}
