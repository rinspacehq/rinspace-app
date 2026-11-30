import Feather from '@expo/vector-icons/Feather';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ApiError, request, voteInPoll } from './api';
import type { Poll } from './api';
import { pollEnded, pollShare } from './polls';
import { Action, t, usePalette } from './ui';

const pollDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const formatNumber = new Intl.NumberFormat();
const snapshots = new Map<string, { poll?: Poll; voting: boolean }>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function setSnapshot(key: string, entry: { poll?: Poll; voting: boolean }) {
  snapshots.set(key, entry);
  if (snapshots.size > 100) {
    for (const [id, snapshot] of snapshots) {
      if (id !== key && !snapshot.voting) {
        snapshots.delete(id);
        break;
      }
    }
  }
  listeners.forEach(listener => listener());
}

export function PollCard({ initial, token, accountId, requireAccount }: {
  initial: Poll; token?: string; accountId?: string; requireAccount?: () => void;
}) {
  const palette = usePalette();
  const key = accountId ? `${accountId}:${initial.id}` : '';
  const current = useSyncExternalStore(subscribe, () => snapshots.get(key));
  // Keep a confirmed vote across the timeline and detail screen while using fresher counts when available.
  const knownPoll = current?.poll && (!initial.voted || current.poll.votes_count > initial.votes_count) ? current.poll : initial;
  const [endedPoll, setEndedPoll] = useState<Poll>();
  const poll = knownPoll.expired ? knownPoll : endedPoll ?? knownPoll;
  const [choices, setChoices] = useState<number[]>([]);
  const [error, setError] = useState<'expired' | 'failed'>();
  const [elapsed, setElapsed] = useState(false);
  const expires = poll.expires_at ? Date.parse(poll.expires_at) : NaN;
  const expired = elapsed || pollEnded(poll);
  const result = expired || Boolean(poll.voted);
  const voteCount = poll.multiple ? poll.voters_count ?? poll.votes_count : poll.votes_count;
  const busy = current?.voting ?? false;

  useEffect(() => {
    const remaining = expires - Date.now();
    if (!poll.expired && remaining > 0 && remaining <= 2_147_483_647) {
      const timer = setTimeout(() => setElapsed(true), remaining + 5);
      return () => clearTimeout(timer);
    }
  }, [expires, poll.expired]);

  useEffect(() => {
    if (!expired || knownPoll.expired) return;
    const abort = new AbortController();
    void request<Poll>(`/api/v1/polls/${encodeURIComponent(knownPoll.id)}`, { signal: abort.signal }, token).then(latest => {
      if (!abort.signal.aborted && latest.id === knownPoll.id && latest.expired) setEndedPoll(latest);
    }).catch(() => undefined);
    return () => abort.abort();
  }, [expired, knownPoll.expired, knownPoll.id, token]);

  async function vote() {
    if (!token || !key || error === 'expired') {
      setError(undefined);
      requireAccount?.();
      return;
    }
    if (!choices.length || result || pollEnded(poll) || snapshots.get(key)?.voting) return;
    setError(undefined);
    setSnapshot(key, { poll: current?.poll, voting: true });
    try {
      const updated = await voteInPoll(poll, choices, token);
      if (updated.id !== poll.id) throw new Error('Unexpected poll');
      setSnapshot(key, { poll: updated, voting: false });
    } catch (reason) {
      let recovered: Poll | undefined;
      if (!(reason instanceof ApiError && reason.status === 401)) {
        const latest = await request<Poll>(`/api/v1/polls/${encodeURIComponent(poll.id)}`, {}, token).catch(() => undefined);
        if (latest?.id === poll.id && (latest.voted || latest.expired)) recovered = latest;
      }
      setSnapshot(key, { poll: recovered ?? current?.poll, voting: false });
      if (!recovered) setError(reason instanceof ApiError && reason.status === 401 ? 'expired' : 'failed');
    }
  }

  return <View testID={`rinspace-poll-${poll.id}`} style={styles.poll}>
    {poll.options.map((option, index) => {
      const checked = (result ? poll.own_votes : choices)?.includes(index) ?? false;
      const percentage = result ? pollShare(poll, option) : undefined;
      const row = [styles.option, { borderColor: checked ? palette.accent : palette.line, backgroundColor: palette.surface }];
      if (result) return <View key={index} style={row}>
        {percentage !== undefined && <View pointerEvents="none" style={[styles.fill, { width: `${percentage}%`, backgroundColor: palette.accent }]} />}
        {checked && <Feather name="check" size={15} color={palette.accent} accessibilityLabel={t('已投给此选项', 'Your choice')} />}
        <Text style={[styles.label, { color: palette.text }]}>{option.title}</Text>
        {percentage !== undefined && <Text style={{ color: palette.secondary }}>{percentage}%</Text>}
      </View>;
      return <Pressable key={index} accessibilityRole={poll.multiple ? 'checkbox' : 'radio'} accessibilityState={{ checked, disabled: busy }}
        disabled={busy} onPress={() => setChoices(previous => poll.multiple
          ? checked ? previous.filter(value => value !== index) : [...previous, index] : [index])}
        style={({ pressed }) => [row, { backgroundColor: checked || pressed ? palette.background : palette.surface }]}>
        <Feather name={poll.multiple ? checked ? 'check-square' : 'square' : checked ? 'check-circle' : 'circle'} size={18} color={palette.accent} />
        <Text style={[styles.label, { color: palette.text }]}>{option.title}</Text>
      </Pressable>;
    })}
    <Text testID={`rinspace-poll-summary-${poll.id}`} style={{ color: palette.secondary, fontSize: 13 }}>
      {[t(`${formatNumber.format(voteCount)} 人投票`, `${formatNumber.format(voteCount)} voted`),
        expired ? t('已结束', 'Closed') : Number.isFinite(expires) ? t(`${pollDate.format(expires)} 截止`, `Ends ${pollDate.format(expires)}`) : undefined,
      ].filter(Boolean).join(' · ')}
    </Text>
    {error && <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>{error === 'expired'
      ? t('请重新登录后投票。', 'Sign in again to vote.')
      : t('投票暂时未成功，请重试。', 'Couldn’t confirm your vote. Try again.')}</Text>}
    {!result && <Action label={busy ? t('正在投票…', 'Voting…') : token && error !== 'expired' ? t('投票', 'Vote') : t('登录后投票', 'Sign in to vote')}
      disabled={busy || (Boolean(token) && !choices.length)} onPress={() => void vote()} />}
  </View>;
}

const styles = StyleSheet.create({
  poll: { marginTop: 8, gap: 7 },
  option: { minHeight: 44, position: 'relative', overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { flex: 1, fontSize: 15 },
  fill: { position: 'absolute', top: 0, bottom: 0, start: 0, opacity: 0.16 },
});
