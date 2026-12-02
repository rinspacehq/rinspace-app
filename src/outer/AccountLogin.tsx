import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '../inner/api';
import { Action, Feedback, IconButton, t, usePalette } from '../inner/ui';
import { mobileDeviceId, readMobileLoginConfig } from './auth';
import type { MobileLoginConfig, useOuterSession } from './auth';

interface Challenge {
  id: string;
  isUser: boolean;
  resendAt: number;
}

async function cloudBaseProof(config: MobileLoginConfig, action: string, data: object) {
  const client = config.phoneVerificationClientId;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 16_000);
  try {
    const response = await fetch(`https://${client}.api.tcloudbasegateway.com/auth/v1/verification${action}?client_id=${encodeURIComponent(client)}`, {
      method: 'POST', redirect: 'error', credentials: 'omit',
      headers: { 'Content-Type': 'application/json', 'x-device-id': await mobileDeviceId() },
      body: JSON.stringify(data), signal: controller.signal,
    });
    const result = await response.json() as {
      verification_id?: unknown; verification_token?: unknown; is_user?: unknown; error?: unknown;
    };
    if (!response.ok || result.error) throw new ApiError(response.ok ? 400 : response.status);
    return result;
  } finally {
    clearTimeout(timeout);
  }
}

export function AccountLogin({ completeLogin, close }: {
  completeLogin: ReturnType<typeof useOuterSession>['completeLogin'];
  close: () => void;
}) {
  const palette = usePalette();
  const [attempt, setAttempt] = useState(0);
  const [config, setConfig] = useState<MobileLoginConfig>();
  const [configFailed, setConfigFailed] = useState(false);
  const [mode, setMode] = useState<'sms' | 'password'>('sms');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [challenge, setChallenge] = useState<Challenge>();
  const [now, setNow] = useState(Date.now);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string>();
  const working = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setConfigFailed(false);
    void readMobileLoginConfig(controller.signal).then(value => {
      if (!controller.signal.aborted) setConfig(value);
    }).catch(() => { if (!controller.signal.aborted) setConfigFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!challenge) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [challenge]);

  const digits = phone.trim().replace(/^\+86\s*/, '').replace(/[\s-]/g, '');
  const validPhone = /^1\d{10}$/.test(digits);
  const countdown = Math.max(0, Math.ceil(((challenge?.resendAt ?? 0) - now) / 1_000));
  const canSubmit = validPhone && (mode === 'password' ? password.length > 0 : !challenge || /^\d{4,8}$/.test(code));
  const fieldStyle = [styles.input, { borderColor: palette.line, backgroundColor: palette.surface, color: palette.text }];
  const phoneLabel = t('手机号', 'Phone number');
  const codeLabel = t('短信验证码', 'SMS code');
  const passwordLabel = t('密码', 'Password');

  async function submit(sendOnly = false) {
    if (!config || working.current || !validPhone || (!sendOnly && !canSubmit)) return;
    working.current = true;
    setPending(true);
    setMessage(undefined);
    const sending = mode === 'sms' && (sendOnly || !challenge);
    try {
      if (mode === 'password') {
        await completeLogin('password', { phone: `+86${digits}`, password });
      } else if (sending) {
        const result = await cloudBaseProof(config, '', { phone_number: `+86 ${digits}`, target: 'ANY' });
        if (typeof result.verification_id !== 'string' || !result.verification_id) throw new Error('Missing verification ID');
        const sentAt = Date.now();
        setNow(sentAt);
        setChallenge({ id: result.verification_id, isUser: result.is_user === true, resendAt: sentAt + 60_000 });
        setCode('');
        return;
      } else {
        if (!challenge) return;
        const verified = await cloudBaseProof(config, '/verify', { verification_id: challenge.id, verification_code: code });
        if (typeof verified.verification_token !== 'string' || !verified.verification_token) throw new Error('Missing verification proof');
        await completeLogin('sms', { phone: `+86${digits}`, isUser: challenge.isUser, verificationToken: verified.verification_token });
      }
    } catch (error) {
      const status = error instanceof ApiError ? error.status : undefined;
      if (status === 429) setMessage(t('操作太频繁，请稍后再试。', 'Too many attempts. Try again later.'));
      else if (status === 409) setMessage(t('设备数已满。请在已登录的设备上移除旧设备后重试。', 'Device limit reached. Remove an old device and try again.'));
      else if (mode === 'password' && status === 401) setMessage(t('手机号或密码有误。', 'Incorrect phone number or password.'));
      else if (!sending && mode === 'sms' && (status === 400 || status === 401)) setMessage(t('验证码有误或已过期。', 'The code is incorrect or expired.'));
      else setMessage(sending ? t('暂时发不出验证码，请稍后重试。', 'Couldn’t send a code. Try again shortly.')
        : t('暂时无法登录，请重试。', 'Couldn’t sign in. Try again.'));
    } finally {
      working.current = false;
      setPending(false);
    }
  }

  function select(next: typeof mode) {
    setMode(next);
    setPassword('');
    setVisible(false);
    setMessage(undefined);
  }

  const methods = [
    { id: 'sms', label: t('短信验证码', 'SMS code') },
    { id: 'password', label: t('密码登录', 'Password') },
  ] as const;

  return (
    <Modal animationType="slide" visible onRequestClose={() => { if (!working.current) close(); }}>
      <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
        <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t('登录芥子环', 'Sign in to Rinspace')}</Text>
              <IconButton name="x" label={t('关闭', 'Close')} disabled={pending} onPress={close} />
            </View>
            {!config ? <Feedback loading={!configFailed}
              message={configFailed ? t('暂时无法连接登录服务。', 'Couldn’t connect to the sign-in service.') : undefined}
              retry={configFailed ? () => setAttempt(value => value + 1) : undefined} /> : <>
              {config.passwordLoginEnabled && <View accessibilityRole="tablist" style={[styles.methods, { borderColor: palette.line }]}>
                {methods.map(method => <Pressable key={method.id} accessibilityRole="tab" accessibilityState={{ selected: method.id === mode }}
                  disabled={pending} onPress={() => select(method.id)} style={styles.method}>
                  <Text style={{ color: method.id === mode ? palette.accent : palette.secondary, fontWeight: method.id === mode ? '700' : '400' }}>{method.label}</Text>
                </Pressable>)}
              </View>}
              <Text style={{ color: palette.text }}>{phoneLabel}</Text>
              <TextInput testID="rinspace-login-phone" accessibilityLabel={phoneLabel} value={phone} style={fieldStyle}
                autoComplete="tel" keyboardType="phone-pad" maxLength={18} editable={!pending}
                onChangeText={value => { setPhone(value); setChallenge(undefined); setCode(''); setMessage(undefined); }} />
              {mode === 'password' && <>
                <Text style={{ color: palette.text }}>{passwordLabel}</Text>
                <View style={styles.row}>
                  <TextInput testID="rinspace-login-password" accessibilityLabel={passwordLabel} value={password}
                    style={[fieldStyle, styles.screen]} autoComplete="current-password" autoCapitalize="none" autoCorrect={false}
                    secureTextEntry={!visible} editable={!pending} maxLength={128} onChangeText={setPassword}
                    onSubmitEditing={() => void submit()} />
                  <IconButton name={visible ? 'eye-off' : 'eye'} label={visible ? t('隐藏密码', 'Hide password') : t('显示密码', 'Show password')}
                    onPress={() => setVisible(value => !value)} />
                </View>
              </>}
              {mode === 'sms' && challenge && <>
                <Text style={{ color: palette.text }}>{codeLabel}</Text>
                <TextInput accessibilityLabel={codeLabel} value={code} style={fieldStyle}
                  autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'} keyboardType="number-pad"
                  maxLength={8} editable={!pending} onChangeText={setCode} onSubmitEditing={() => void submit()} />
                <Pressable accessibilityRole="button" disabled={pending || countdown > 0} style={styles.retry} onPress={() => void submit(true)}>
                  <Text style={{ color: countdown > 0 ? palette.secondary : palette.accent }}>
                    {countdown > 0 ? t(`${countdown} 秒后重发`, `Resend in ${countdown}s`) : t('重发验证码', 'Resend code')}
                  </Text>
                </Pressable>
              </>}
              {mode === 'sms' && !challenge && <Text style={{ color: palette.secondary }}>{t('未注册的手机号验证后将创建账号。', 'New phone numbers register after verification.')}</Text>}
              {message && <Text accessibilityRole="alert" style={{ color: palette.text }}>{message}</Text>}
              <Action label={pending ? t('请稍候…', 'Please wait…')
                : (mode === 'password' || challenge) ? t('登录', 'Sign in') : t('发送验证码', 'Send code')}
                disabled={!canSubmit || pending} onPress={() => void submit()} />
            </>}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, content: { width: '100%', maxWidth: 480, alignSelf: 'center', padding: 22, gap: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  title: { fontSize: 26, fontWeight: '700', flexShrink: 1 },
  methods: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  method: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  retry: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
});
