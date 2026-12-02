import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Keyboard, Linking, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { ApiError, postJson, request } from '../inner/api';
import { Action, Feedback, IconButton, t, usePalette } from '../inner/ui';
import { siteOrigin } from '../navigation';
import type { useOuterSession } from './auth';
import { sponsorFen, yuanFromFen } from './walletApi';

type Order = { orderNo: string; amountFen: number; status: 'pending' | 'paid' };
type Checkout = { url: string; body: string };
type Attempt = { key: string; amountFen: number; message: string };

const prefix = '/api/mobile/sponsor/v1/orders';
const orderPattern = /^RSN[a-f0-9]{30}$/;
const presets = [1, 5, 10, 20, 50, 100];
const storageKey = 'rinspace.sponsor.pending.v1';
const storage = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

async function pendingOrderKey(uid: string) {
  const accountHash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, uid);
  return `${storageKey}.${accountHash}`;
}

function checkOrder(value: Order, expected?: string) {
  if (!value || !orderPattern.test(value.orderNo) || (expected && expected !== value.orderNo) ||
      !Number.isInteger(value.amountFen) || value.amountFen % 100 !== 0 || value.amountFen < 100 || value.amountFen > 1_000_000 ||
      !['pending', 'paid'].includes(value.status)) throw new Error('Invalid sponsor order');
  return value;
}

function checkCheckout(value: Checkout) {
  const url = new URL(value.url);
  if (url.origin !== 'https://openapi.alipay.com' || url.username || url.password || url.hash ||
      url.pathname !== '/gateway.do' || typeof value.body !== 'string' || !value.body || value.body.length > 32_768) throw new Error('Invalid checkout');
  return value;
}

export function NativeSponsorForm({ auth, login }: { auth: ReturnType<typeof useOuterSession>; login: () => void }) {
  const palette = usePalette();
  const uid = auth.user?.id;
  const [custom, setCustom] = useState('');
  const [message, setMessage] = useState('');
  const [order, setOrder] = useState<Order>();
  const [checkout, setCheckout] = useState<Checkout>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(uid));
  const outstanding = useRef(false);
  const attempt = useRef<Attempt | undefined>(undefined);
  const amountFen = sponsorFen(custom);

  async function token() {
    const access = await auth.getToken();
    if (!access) throw new ApiError(401);
    return access;
  }

  useEffect(() => {
    let active = true;
    if (!uid) return;
    void pendingOrderKey(uid).then(key => SecureStore.getItemAsync(key, storage)).then(saved => {
      if (!active || !saved) return;
      const value = JSON.parse(saved) as { uid: string; order: Order };
      if (value.uid === uid) setOrder(checkOrder(value.order));
    }).catch(() => {
      if (active) setError(t('暂时无法恢复赞助记录', 'Couldn’t restore the order'));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [uid]);

  async function updateOrder(next: Order) {
    if (!uid) return;
    const key = await pendingOrderKey(uid);
    if (next.status === 'paid') await SecureStore.deleteItemAsync(key, storage);
    else await SecureStore.setItemAsync(key, JSON.stringify({ uid, order: next }), storage);
    setOrder(next);
  }

  async function run(command: (access: string) => Promise<void>) {
    if (outstanding.current) return;
    outstanding.current = true;
    setBusy(true);
    setError('');
    try {
      await command(await token());
    } catch (reason) {
      setError(reason instanceof ApiError && reason.status === 401
        ? t('请重新登录后查看这笔赞助。', 'Sign in again to view this sponsorship.')
        : t('暂时无法处理这笔赞助，请重试。', 'Couldn’t process this sponsorship. Please retry.'));
    } finally {
      outstanding.current = false;
      setBusy(false);
    }
  }

  function preparePayment(next?: Order) {
    if (!next && !amountFen) return;
    Keyboard.dismiss();
    void run(async access => {
      const note = message.trim();
      let current = next;
      if (!current && amountFen) {
        let pending = attempt.current;
        if (!pending || pending.amountFen !== amountFen || pending.message !== note) {
          pending = { key: Crypto.randomUUID(), amountFen, message: note };
          attempt.current = pending;
        }
        current = checkOrder(await postJson<Order>(prefix, { amountFen: pending.amountFen, message: pending.message },
          access, { 'Idempotency-Key': pending.key }));
        if (current.amountFen !== amountFen) throw new Error('Amount mismatch');
      }
      if (!current) return;
      await updateOrder(current);
      if (current.status === 'paid') return;
      const response = await postJson<Checkout & { order: Order }>(`${prefix}/${current.orderNo}/payment-session`, {}, access);
      if (checkOrder(response.order, current.orderNo).amountFen !== current.amountFen) throw new Error('Payment mismatch');
      setCheckout(checkCheckout(response));
    });
  }

  function refreshOrder() {
    setCheckout(undefined);
    if (order) void run(async access => {
      await updateOrder(checkOrder(await request<Order>(`${prefix}/${order.orderNo}`, {}, access), order.orderNo));
    });
  }

  if (!uid) return <Action label={t('登录后赞助', 'Sign in to sponsor')} onPress={login} disabled={auth.busy} />;
  if (loading) return <Feedback loading />;
  return <>
    {order ? <>
      <Text style={[styles.total, { color: palette.text }]}>{yuanFromFen(String(order.amountFen))}</Text>
      <Text style={{ color: palette.secondary }} accessibilityLiveRegion="polite">{order.status === 'paid' ? t('赞助已到账', 'Sponsorship confirmed') :
        t('等待支付宝确认', 'Awaiting Alipay confirmation')}</Text>
      {order.status === 'pending' ? <>
        <Action label={t('继续前往支付宝', 'Continue to Alipay')} onPress={() => preparePayment(order)} disabled={busy} />
        <Action label={t('查询付款结果', 'Check payment')} onPress={refreshOrder} disabled={busy} />
      </> : <Action label={t('再次赞助', 'Sponsor again')} onPress={() => { setOrder(undefined); attempt.current = undefined; setMessage(''); setCustom(''); }} />}
    </> : <>
      <View style={styles.presets}>
        {presets.map(yuan => <Pressable key={yuan} accessibilityRole="button" accessibilityState={{ selected: amountFen === yuan * 100 }}
          disabled={busy} onPress={() => setCustom(String(yuan))} style={[styles.preset, { borderColor: palette.line, backgroundColor: amountFen === yuan * 100 ? palette.accent : palette.surface }]}>
          <Text style={{ color: amountFen === yuan * 100 ? palette.onAccent : palette.text }}>¥{yuan}</Text>
        </Pressable>)}
      </View>
      <TextInput style={[styles.input, { borderColor: palette.line, color: palette.text }]}
        value={custom} onChangeText={setCustom} editable={!busy} keyboardType="number-pad" maxLength={5}
        accessibilityLabel={t('自定义金额（元）', 'Custom amount (CNY)')} placeholder={t('自定义金额（1–10000 元）', 'Custom amount (CNY 1–10,000)')} placeholderTextColor={palette.secondary} />
      {custom && !amountFen ? <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>
        {t('请输入 1 到 10000 之间的整数。', 'Enter a whole number from 1 to 10,000.')}
      </Text> : null}
      <TextInput style={[styles.input, styles.message, { borderColor: palette.line, color: palette.text }]}
        value={message} onChangeText={setMessage} editable={!busy} multiline maxLength={120}
        accessibilityLabel={t('公开留言', 'Public message')} placeholder={t('公开留言（选填）', 'Public message (optional)')} placeholderTextColor={palette.secondary} />
      <Action label={amountFen ? t(`支付 ${yuanFromFen(String(amountFen))}`, `Pay ${yuanFromFen(String(amountFen))}`) : t('前往支付宝', 'Continue to Alipay')}
        onPress={() => preparePayment()} disabled={busy || !amountFen} />
    </>}
    {error ? <Text accessibilityLiveRegion="polite" style={{ color: palette.secondary }}>{error}</Text> : null}
    {checkout && order && <PaymentSheet checkout={checkout} order={order} close={refreshOrder} />}
  </>;
}

function PaymentSheet({ checkout, order, close }: { checkout: Checkout; order: Order; close: () => void }) {
  const palette = usePalette();
  const returnPath = `/sponsor/supporters/${order.orderNo}`;
  const handedOff = useRef(false);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' || !handedOff.current) return;
      handedOff.current = false;
      close();
    });
    return () => subscription.remove();
  }, [close]);
  return <Modal onRequestClose={close}>
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.background }}>
      <View style={styles.checkoutHeader}>
        <Text accessibilityRole="header" style={[styles.total, { flex: 1, color: palette.text }]}>{t('支付宝', 'Alipay')}</Text>
        <IconButton name="x" label={t('关闭付款', 'Close checkout')} onPress={close} />
      </View>
      <WebView source={{ uri: checkout.url, method: 'POST', body: checkout.body }} originWhitelist={['*']}
        allowFileAccess={false} mixedContentMode="never" setSupportMultipleWindows={false}
        onShouldStartLoadWithRequest={({ url: value }) => {
          try {
            const target = new URL(value);
            if (target.username || target.password) return false;
            if (target.origin === siteOrigin && target.pathname === returnPath) { close(); return false; }
            if (target.protocol === 'alipays:' && target.hostname === 'platformapi' && target.pathname === '/startapp') {
              handedOff.current = true;
              void Linking.openURL(value).catch(() => {
                handedOff.current = false;
                Alert.alert(t('暂时无法打开支付宝', 'Couldn’t open Alipay'));
              });
              return false;
            }
            return target.protocol === 'https:' && (target.hostname === 'alipay.com' || target.hostname.endsWith('.alipay.com'));
          } catch {
            return false;
          }
        }}
        renderError={() => <Feedback message={t('支付宝页面暂时无法打开', 'Couldn’t load Alipay')} retry={close} />} />
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preset: { minWidth: 56, minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
  input: { alignSelf: 'stretch', minHeight: 46, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10 },
  message: { minHeight: 72, textAlignVertical: 'top' },
  total: { fontSize: 19, fontWeight: '600' },
  checkoutHeader: { flexDirection: 'row', alignItems: 'center', padding: 12 },
});
