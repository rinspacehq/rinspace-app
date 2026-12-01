import Feather from '@expo/vector-icons/Feather';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Alert, AppState, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { request, secureUrl } from '../inner/api';
import { Action, Feedback, t, usePalette } from '../inner/ui';
import { navigationTarget, siteOrigin } from '../navigation';
import { AccountPage, AccountRow } from '../shell/AccountSettings';

export async function openSupportPage(url: string) {
  if (navigationTarget(url) !== 'site') return;
  const { pathname } = new URL(url);
  if (pathname !== '/wallet' && pathname !== '/sponsor' && !pathname.startsWith('/sponsor/supporters/')) return;
  try {
    Alert.alert('Android handoff target', url, [
      { text: 'Return to Rinspace' },
      { text: 'Open in browser', onPress: () => void WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url)).catch(() => {
        Alert.alert('Browser unavailable');
      }) },
    ]);
  } catch {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(t('暂时无法打开官网', 'Couldn’t open the website'));
    }
  }
}

export function Wallet() {
  const palette = usePalette();
  const web = (view?: 'recharge' | 'statements' | 'conversion' | 'appeals') => {
    const url = new URL('/wallet', siteOrigin);
    if (view) url.searchParams.set('view', view);
    void openSupportPage(url.href);
  };
  return <AccountPage testID="rinspace-wallet-page">
    <View style={[styles.summary, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <Feather name="credit-card" size={24} color={palette.accent} />
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t('善功钱包', 'Shangong wallet')}</Text>
      <Text style={[styles.description, { color: palette.secondary }]}>
        {t('在芥子环官网登录后查看善功和善功（绑）余额。', 'Sign in on Rinspace to see your ordinary and bound Shangong balances.')}
      </Text>
      <Action label={t('查看余额', 'View balances')} onPress={() => web()} />
    </View>
    <View style={styles.group}>
      <AccountRow label={t('充值', 'Top up')} icon="plus-circle" web testID="rinspace-wallet-recharge" onPress={() => web('recharge')} />
      <AccountRow label={t('交易记录', 'Transactions')} icon="list" web testID="rinspace-wallet-transactions" onPress={() => web('statements')} />
    </View>
    <View style={styles.group}>
      <AccountRow label={t('善功转换', 'Convert Shangong')} icon="repeat" web onPress={() => web('conversion')} />
      <AccountRow label={t('申诉', 'Appeals')} icon="help-circle" web onPress={() => web('appeals')} />
    </View>
  </AccountPage>;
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

let fixtureNetworkFailure = true;

export function Sponsor() {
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
    const supporters = fixtureNetworkFailure ? Promise.reject(new Error('One simulated network interruption')) :
      request<{ items: unknown[] }>('/api/sponsor/supporters?limit=24', { signal: attempt.signal });
    fixtureNetworkFailure = false;
    void supporters.then(response => {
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

  return <AccountPage testID="rinspace-sponsor-page" refresh={refresh} loading={loading && Boolean(rows)}>
    <View style={[styles.summary, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <Feather name="heart" size={24} color={palette.accent} />
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t('支持芥子环', 'Support Rinspace')}</Text>
      <Text style={[styles.description, { color: palette.secondary }]}>
        {t('到芥子环官网选择金额和留言，再用支付宝付款。赞助记录和留言会公开。', 'Choose an amount and leave a message on Rinspace, then pay with Alipay. Sponsorship records and messages are public.')}
      </Text>
      <Action label={t('前往赞助', 'Sponsor on Rinspace')} onPress={() => void openSupportPage(`${siteOrigin}/sponsor`)} />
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
