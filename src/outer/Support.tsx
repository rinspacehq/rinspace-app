import Feather from '@expo/vector-icons/Feather';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Alert, AppState, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { request, secureUrl } from '../inner/api';
import { Feedback, t, usePalette } from '../inner/ui';
import { navigationTarget, siteOrigin } from '../navigation';
import { AccountPage, AccountRow } from '../shell/AccountSettings';
import type { useOuterSession } from './auth';
import { NativeSponsorForm } from './NativeSponsor';

export async function openSupportPage(url: string) {
  if (navigationTarget(url) !== 'site') return;
  const { pathname } = new URL(url);
  if (pathname !== '/wallet' && pathname !== '/sponsor' && !pathname.startsWith('/sponsor/supporters/')) return;
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(t('暂时无法打开官网', 'Couldn’t open the website'));
    }
  }
}

type Supporter = {
  orderNo: string;
  nickname: string;
  avatarUrl?: string;
  amountFen: number;
  message: string;
  paidAt: Date;
};

const amount = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'CNY', maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

function supporter(value: unknown): Supporter | undefined {
  if (!value || typeof value !== 'object') return;
  const row = value as Record<string, unknown>;
  if (typeof row.orderNo !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(row.orderNo) ||
      typeof row.amountFen !== 'number' || !Number.isSafeInteger(row.amountFen) || row.amountFen <= 0 ||
      typeof row.paidAt !== 'string') return;
  const paidAt = new Date(row.paidAt);
  if (!Number.isFinite(paidAt.getTime())) return;
  return {
    orderNo: row.orderNo,
    nickname: typeof row.nickname === 'string' && row.nickname.trim() ? row.nickname.trim() : t('赞助者', 'Supporter'),
    avatarUrl: typeof row.avatarUrl === 'string' ? secureUrl(row.avatarUrl) ?? undefined : undefined,
    amountFen: row.amountFen,
    message: typeof row.message === 'string' ? row.message.trim() : '',
    paidAt,
  };
}

function SupporterRow({ row }: { row: Supporter }) {
  const palette = usePalette();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const reference = new URL(`/sponsor/supporters/${encodeURIComponent(row.orderNo)}`, siteOrigin).href;
  return <Pressable accessibilityRole="button" accessibilityHint={t('在官网查看公开记录', 'Opens the public record on Rinspace')}
    onPress={() => void openSupportPage(reference)} testID={`rinspace-supporter-${row.orderNo}`}
    style={({ pressed }) => [styles.supporter, { borderBottomColor: palette.line, backgroundColor: pressed ? palette.background : palette.surface }]}>
    {row.avatarUrl && !avatarFailed ?
      <Image source={{ uri: row.avatarUrl }} style={styles.avatar} onError={() => setAvatarFailed(true)} /> :
      <View style={[styles.avatar, styles.initial, { backgroundColor: palette.background }]}>
        <Text style={{ color: palette.accent, fontWeight: '600' }}>{Array.from(row.nickname)[0]}</Text>
      </View>}
    <View style={styles.supporterBody}>
      <Text numberOfLines={1} style={[styles.name, { color: palette.text }]}>{row.nickname}</Text>
      {row.message ? <Text numberOfLines={3} style={{ color: palette.secondary }}>{row.message}</Text> : null}
    </View>
    <View style={styles.supporterMeta}>
      <Text style={[styles.name, { color: palette.text }]}>{amount.format(row.amountFen / 100)}</Text>
      <Text style={{ color: palette.secondary, fontSize: 12 }}>{date.format(row.paidAt)}</Text>
    </View>
  </Pressable>;
}

export function Sponsor({ auth, login }: { auth: ReturnType<typeof useOuterSession>; login: () => void }) {
  const palette = usePalette();
  const [rows, setRows] = useState<Supporter[]>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(value => value + 1);
  useEffect(() => {
    const attempt = new AbortController();
    setLoading(true);
    setFailed(false);
    void request<{ items: unknown[] }>('/api/sponsor/supporters?limit=24', { signal: attempt.signal }).then(response => {
      if (attempt.signal.aborted) return;
      if (!Array.isArray(response?.items)) throw new Error('Invalid supporter list');
      const unique = new Map<string, Supporter>();
      for (const item of response.items.slice(0, 24)) {
        const row = supporter(item);
        if (row) unique.set(row.orderNo, row);
      }
      if (response.items.length && !unique.size) throw new Error('Invalid supporter records');
      setRows([...unique.values()]);
    }).catch(() => {
      if (!attempt.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!attempt.signal.aborted) setLoading(false);
    });
    return () => attempt.abort();
  }, [revision]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') setRevision(value => value + 1);
    });
    return () => listener.remove();
  }, []);

  return <AccountPage testID="rinspace-sponsor-page" refresh={refresh} loading={loading && Boolean(rows)} keyboardShouldPersistTaps="handled">
    <View style={[styles.summary, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <Feather name="heart" size={24} color={palette.accent} />
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t('支持芥子环', 'Support Rinspace')}</Text>
      <Text style={[styles.description, { color: palette.secondary }]}>
        {t('赞助记录和留言会公开。', 'Sponsorship records and messages are public.')}
      </Text>
      <NativeSponsorForm key={auth.user?.id ?? 'guest'} auth={auth} login={login} />
      {!auth.user ? <AccountRow label={t('在官网赞助', 'Sponsor on Rinspace')} onPress={() => void openSupportPage(`${siteOrigin}/sponsor`)} web icon="external-link" /> : null}
    </View>
    <Text accessibilityRole="header" style={[styles.heading, { color: palette.text }]}>{t('近期赞助', 'Recent supporters')}</Text>
    {loading && !rows ? <Feedback loading /> : null}
    {failed ? <Feedback message={t('暂时无法加载赞助记录', 'Couldn’t load supporters')} retry={refresh} /> : null}
    {rows?.length === 0 && !failed ? <Feedback message={t('暂无赞助记录', 'No sponsorships yet')} /> : null}
    {Boolean(rows?.length) && <View style={styles.group}>
      {rows?.map(row => <SupporterRow key={row.orderNo} row={row} />)}
    </View>}
  </AccountPage>;
}

const styles = StyleSheet.create({
  summary: { alignItems: 'flex-start', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 10 },
  title: { fontSize: 23, fontWeight: '700' },
  description: { fontSize: 15, lineHeight: 22 },
  group: { borderRadius: 14, overflow: 'hidden' },
  heading: { fontSize: 17, fontWeight: '600', paddingHorizontal: 4 },
  supporter: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, minHeight: 60, borderBottomWidth: StyleSheet.hairlineWidth },
  avatar: { width: 38, height: 38, borderRadius: 19 },
  initial: { justifyContent: 'center', alignItems: 'center' },
  supporterBody: { flex: 1, gap: 3 },
  supporterMeta: { alignItems: 'flex-end', gap: 3, flexShrink: 0 },
  name: { fontSize: 15, fontWeight: '600' },
});
