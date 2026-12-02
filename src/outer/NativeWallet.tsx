import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ApiError } from '../inner/api';
import { Action, Feedback, t, usePalette } from '../inner/ui';
import { siteOrigin } from '../navigation';
import { AccountPage, AccountRow } from '../shell/AccountSettings';
import type { useOuterSession } from './auth';
import { openSupportPage } from './Support';
import { groupQuantity, statementFilters, walletReceipt, walletStatements, walletSummary, yuanFromFen } from './walletApi';
import type { Statement, StatementFilter, Summary } from './walletApi';

type Account = ReturnType<typeof useOuterSession>;

const labels: Record<string, string> = {
  all: t('全部', 'All'), recharge: t('充值', 'Top up'), spend: t('消费', 'Spending'), received: t('获赏', 'Received'),
  conversion: t('转换', 'Conversion'), refund: t('退款', 'Refund'), ai: t('琳用量', 'Rin usage'),
};

const states: Record<string, string> = {
  COMPLETED: t('已完成', 'Completed'), CREDIT_POSTED: t('已到账', 'Credited'), RESERVED: t('待支付', 'Awaiting payment'),
  PAYABLE: t('待支付', 'Awaiting payment'), PAID_CONFIRMED: t('支付已确认', 'Payment confirmed'),
  CLOSED_UNPAID: t('已关闭', 'Closed'), REJECTED: t('已拒绝', 'Declined'), CANCELLED: t('已取消', 'Cancelled'),
  QUERY_UNKNOWN: t('待确认', 'Pending confirmation'), RESULT_UNKNOWN: t('待确认', 'Pending confirmation'),
  PENDING: t('处理中', 'Pending'), APPROVED_QUEUED: t('处理中', 'Pending'), SUBMITTED: t('处理中', 'Pending'),
  CLOSE_PENDING: t('关闭中', 'Closing'), FAILED_FINAL: t('处理失败', 'Failed'), EXCEPTION: t('处理异常', 'Needs review'),
  REQUESTED_RESERVED: t('待审核', 'Under review'), CHANNEL_SUCCEEDED: t('渠道已确认', 'Provider confirmed'),
};

const dates = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const unitName = (unit: Statement['unit']) => unit === 'SG' ? t('善功', 'Shangong') : t('善功（绑）', 'Bound Shangong');
const description = (entry: Statement) => labels[entry.perspective] ?? t('交易', 'Transaction');
const detail = (entry: Statement) => states[entry.state] ?? t('查看处理状态', 'Check status');

function website(path: string) {
  void openSupportPage(new URL(path, siteOrigin).href);
}

function WalletLogin({ login, busy, reason }: { login: () => void; busy: boolean; reason?: string }) {
  return <>
    <Feedback loading={busy} message={reason ?? t('登录后查看善功余额和交易记录。', 'Sign in to view your balances and transactions.')} />
    <Action label={t('登录', 'Sign in')} onPress={login} disabled={busy} />
    <AccountRow label={t('在官网查看钱包', 'Wallet on Rinspace')} web icon="external-link" onPress={() => website('/wallet')} />
  </>;
}

export function NativeWallet({ auth, login, openReceipt }: { auth: Account; login: () => void; openReceipt: (id: string) => void }) {
  const palette = usePalette();
  const uid = auth.user?.id;
  const [summary, setSummary] = useState<{ uid: string; value: Summary }>();
  const [filter, setFilter] = useState<StatementFilter>('all');
  const [page, setPage] = useState<{ uid: string; filter: StatementFilter; items: Statement[]; next?: string }>();
  const [cursor, setCursor] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<number>();
  const refresh = () => { setCursor(undefined); setRevision(value => value + 1); };
  const visibleSummary = summary?.uid === uid ? summary?.value : undefined;
  const visiblePage = page?.uid === uid && page?.filter === filter ? page : undefined;

  useEffect(() => {
    if (!uid) return;
    const abort = new AbortController();
    setPending(true);
    setError(undefined);
    void (async () => {
      const token = await auth.getToken();
      if (!token) throw new ApiError(401);
      const [balances, rows] = await Promise.all([
        cursor ? Promise.resolve(undefined) : walletSummary(token, abort.signal),
        walletStatements(token, filter, cursor, abort.signal),
      ]);
      if (abort.signal.aborted) return;
      if (balances) setSummary({ uid, value: balances });
      setPage(current => ({
        uid, filter, next: rows.next,
        items: cursor && current?.uid === uid && current.filter === filter
          ? [...new Map([...current.items, ...rows.items].map(row => [row.id, row])).values()]
          : rows.items,
      }));
    })().catch(reason => {
      if (!abort.signal.aborted) setError(reason instanceof ApiError ? reason.status : 0);
    }).finally(() => {
      if (!abort.signal.aborted) setPending(false);
    });
    return () => abort.abort();
  }, [auth.getToken, cursor, filter, revision, uid]);

  if (!uid || error === 401) return <AccountPage testID="rinspace-wallet-page">
    <WalletLogin login={login} busy={auth.busy} reason={error === 401 ? t('请重新登录钱包。', 'Sign in again to view the wallet.') : undefined} />
  </AccountPage>;

  return <AccountPage testID="rinspace-wallet-page" refresh={refresh} loading={pending && Boolean(visibleSummary)}>
    {visibleSummary && <View style={[styles.balances, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      {(['ordinary', 'bound'] as const).map(unit => <View key={unit} style={styles.balance}>
        <Text style={{ color: palette.secondary }}>{t('可用', 'Available')} · {unitName(unit === 'ordinary' ? 'SG' : 'SG_BOUND')}</Text>
        <Text selectable style={[styles.amount, { color: palette.text }]}>{groupQuantity(visibleSummary[unit].available)}</Text>
      </View>)}
    </View>}
    {error !== undefined && <>
      <Feedback message={t('暂时无法更新钱包', 'Couldn’t refresh the wallet')} retry={refresh} />
      <AccountRow label={t('在官网查看钱包', 'Wallet on Rinspace')} web icon="external-link" onPress={() => website('/wallet')} />
    </>}
    {pending && !visibleSummary && <Feedback loading />}
    <AccountRow label={t('充值', 'Top up')} icon="plus-circle" web onPress={() => website('/wallet?view=recharge')} />
    <Text accessibilityRole="header" style={[styles.heading, { color: palette.text }]}>{t('交易记录', 'Transactions')}</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
      {statementFilters.map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: filter === value }}
        onPress={() => { if (filter !== value) { setCursor(undefined); setFilter(value); } }}
        style={[styles.filter, { backgroundColor: filter === value ? palette.accent : palette.surface }]}>
        <Text style={{ color: filter === value ? palette.onAccent : palette.text }}>{labels[value]}</Text>
      </Pressable>)}
    </ScrollView>
    {visiblePage?.items.map(row => <AccountRow key={row.id} testID={`rinspace-wallet-receipt-${row.id}`}
      label={`${description(row)} · ${groupQuantity(row.quantity)} ${unitName(row.unit)}`}
      detail={row.title || `${dates.format(new Date(row.createdAt))} · ${detail(row)}`}
      icon="file-text" onPress={() => openReceipt(row.id)} />)}
    {visiblePage?.items.length === 0 && !pending && error === undefined ? <Feedback message={t('暂无交易记录', 'No transactions yet')} /> : null}
    {visiblePage?.next && <Action label={t('加载更多', 'Load more')} disabled={pending} onPress={() => setCursor(visiblePage.next)} />}
    <AccountRow label={t('善功转换', 'Convert Shangong')} icon="repeat" web onPress={() => website('/wallet?view=conversion')} />
    <AccountRow label={t('申诉', 'Appeals')} icon="help-circle" web onPress={() => website('/wallet?view=appeals')} />
  </AccountPage>;
}

export function WalletReceipt({ id, auth, login }: { id: string; auth: Account; login: () => void }) {
  const palette = usePalette();
  const uid = auth.user?.id;
  const [result, setResult] = useState<{ uid: string; value: Statement }>();
  const [error, setError] = useState<number>();
  const [revision, setRevision] = useState(0);
  const row = result?.uid === uid && result?.value.id === id ? result.value : undefined;
  useEffect(() => {
    if (!uid) return;
    const abort = new AbortController();
    setError(undefined);
    void auth.getToken().then(token => {
      if (!token) throw new ApiError(401);
      return walletReceipt(token, id, abort.signal);
    }).then(value => {
      if (!abort.signal.aborted) setResult({ uid, value });
    }).catch(reason => {
      if (!abort.signal.aborted) setError(reason instanceof ApiError ? reason.status : 0);
    });
    return () => abort.abort();
  }, [auth.getToken, id, revision, uid]);
  return <AccountPage testID="rinspace-wallet-receipt">
    {!uid || error === 401 ? <WalletLogin login={login} busy={auth.busy} /> :
      row ? <View style={[styles.receipt, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <Text style={[styles.heading, { color: palette.text }]}>{description(row)} · {detail(row)}</Text>
        <Text style={[styles.amount, { color: palette.text }]}>{groupQuantity(row.quantity)} {unitName(row.unit)}</Text>
        {row.title ? <Text style={{ color: palette.text }}>{row.title}</Text> : null}
        {row.amountFen ? <Text style={{ color: palette.text }}>{yuanFromFen(row.amountFen)}</Text> : null}
        <Text style={{ color: palette.secondary }}>{dates.format(new Date(row.createdAt))}</Text>
        <Text selectable style={{ color: palette.secondary }}>{row.id}</Text>
      </View> :
      <Feedback loading={error === undefined} message={error !== undefined ? t('暂时无法读取凭证', 'Couldn’t load the receipt') : undefined}
        retry={error === undefined ? undefined : () => setRevision(value => value + 1)} />}
  </AccountPage>;
}

const styles = StyleSheet.create({
  balances: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 16, flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  balance: { flexGrow: 1, flexBasis: 120, gap: 6 },
  amount: { fontSize: 26, fontWeight: '700' },
  heading: { fontSize: 18, fontWeight: '700' },
  filters: { gap: 6 },
  filter: { borderRadius: 22, minHeight: 44, justifyContent: 'center', paddingHorizontal: 14 },
  receipt: { gap: 8, padding: 16, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
});
