import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError, request } from '../inner/api';
import { Action, Feedback, IconButton, t, usePalette } from '../inner/ui';
import { outerAccountProfile } from './api';
import { qrLoginCode } from './qrLogin';

type Challenge = { code: string; clientLabel: string; pairingCode: string; accountName: string };
type Scanner = { step: 'scan' | 'reading' | 'approved' }
  | { step: 'confirm'; challenge: Challenge }
  | { step: 'error'; message: string };

const loginPath = '/api/identity/v1/qr-login';

function scanError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return t('账号会话已失效，请重新登录后扫描。', 'Your session expired. Sign in again to scan.');
    if (error.status === 410) return t('此二维码已失效，请在网页上生成新码。', 'This code expired. Generate a new one on the website.');
    if (error.status === 404) return t('扫码登录暂未开放。', 'QR sign-in is currently unavailable.');
  }
  return t('连接失败，请检查网络后重试。', 'Check your connection and try again.');
}

export function QRLoginScanner({ onClose, getToken, getSessionId }: {
  onClose: () => void;
  getToken: () => Promise<string | undefined>;
  getSessionId: () => string | undefined;
}) {
  const palette = usePalette();
  const [permission, requestPermission, readPermission] = useCameraPermissions();
  const [cameraActive, setCameraActive] = useState(AppState.currentState === 'active');
  const [scanner, setScanner] = useState<Scanner>({ step: 'scan' });
  const [approving, setApproving] = useState(false);
  const running = useRef<AbortController | undefined>(undefined);
  const sourceSession = useRef(getSessionId());
  const received = useRef(false);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      setCameraActive(state === 'active');
      if (state === 'active') void readPermission().catch(() => undefined);
    });
    return () => { listener.remove(); running.current?.abort(); };
  }, [readPermission]);

  async function send<T>(action: 'inspect' | 'approve', code: string, signal: AbortSignal) {
    const token = await getToken();
    if (!token || !sourceSession.current || getSessionId() !== sourceSession.current) throw new ApiError(401);
    const result = await request<T>(`${loginPath}/${action}`, {
      method: 'POST', signal, redirect: 'error',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }),
    }, token);
    return { result, token };
  }

  async function scan(data: string) {
    if (received.current) return;
    received.current = true;
    const code = qrLoginCode(data);
    if (!code) {
      setScanner({ step: 'error', message: t('请扫描 rinspace.com 登录界面上的二维码。', 'Scan the QR code on the rinspace.com sign-in screen.') });
      return;
    }
    setScanner({ step: 'reading' });
    const controller = new AbortController();
    running.current = controller;
    try {
      const { result, token } = await send<{ clientLabel: string; pairingCode: string }>('inspect', code, controller.signal);
      if (typeof result.clientLabel !== 'string' || !/^\d{6}$/.test(result.pairingCode)) throw new Error('Invalid challenge');
      const account = await outerAccountProfile(token, controller.signal);
      if (!account || getSessionId() !== sourceSession.current) throw new ApiError(401);
      if (!controller.signal.aborted) setScanner({
        step: 'confirm', challenge: { code, clientLabel: result.clientLabel, pairingCode: result.pairingCode, accountName: account.username },
      });
    } catch (error) {
      if (!controller.signal.aborted) setScanner({ step: 'error', message: scanError(error) });
    } finally {
      if (running.current === controller) running.current = undefined;
    }
  }

  async function approve(challenge: Challenge) {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setApproving(true);
    try {
      await send<void>('approve', challenge.code, controller.signal);
      if (!controller.signal.aborted) setScanner({ step: 'approved' });
    } catch (error) {
      if (!controller.signal.aborted) setScanner({ step: 'error', message: scanError(error) });
    } finally {
      if (running.current === controller) running.current = undefined;
      if (!controller.signal.aborted) setApproving(false);
    }
  }

  const close = () => { if (!approving) onClose(); };
  const reset = () => { received.current = false; setScanner({ step: 'scan' }); };
  function cameraPermission() {
    const operation = permission?.canAskAgain === false ? Linking.openSettings() : requestPermission();
    void operation.catch(() => setScanner({ step: 'error', message: t('无法打开相机权限设置。', 'Camera permission settings are unavailable.') }));
  }
  const title = t('扫一扫', 'Scan QR code');

  return (
    <Modal onRequestClose={close} animationType="slide" presentationStyle="fullScreen">
      <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{title}</Text>
          <IconButton name="x" label={t('关闭', 'Close')} disabled={approving} onPress={close} />
        </View>
        <ScrollView contentContainerStyle={styles.content} testID="rinspace-qr-scanner">
          {scanner.step === 'scan' && (permission?.granted ? <>
            <Text style={[styles.copy, { color: palette.secondary }]}>{t('对准官网登录弹窗中的二维码。', 'Point the camera at the code on the Rinspace sign-in screen.')}</Text>
            {cameraActive && <CameraView facing="back" style={styles.camera} barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={event => void scan(event.data)}
              onMountError={() => setScanner({ step: 'error', message: t('相机暂时不可用。', 'The camera is unavailable.') })} />}
          </> : <>
            <Text style={[styles.copy, { color: palette.secondary }]}>{t('允许使用相机后即可扫码。', 'Allow camera access to scan a QR code.')}</Text>
            <Action label={permission?.canAskAgain === false ? t('打开权限设置', 'Open settings') : t('允许使用相机', 'Allow camera access')} onPress={cameraPermission} />
          </>)}
          {scanner.step === 'reading' && <Feedback loading />}
          {scanner.step === 'error' && <>
            <Feedback message={scanner.message} />
            <Action label={t('重新扫描', 'Scan again')} onPress={reset} />
          </>}
          {scanner.step === 'confirm' && <>
            <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t('确认网页登录', 'Confirm browser sign-in')}</Text>
            <View style={[styles.details, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <Text style={[styles.copy, { color: palette.text }]}>rinspace.com</Text>
              <Text style={[styles.copy, { color: palette.text }]}>{scanner.challenge.clientLabel}</Text>
              <Text style={[styles.copy, { color: palette.text }]}>@{scanner.challenge.accountName}</Text>
              <Text style={[styles.copy, { color: palette.secondary }]}>{t('对照码', 'Matching code')} {scanner.challenge.pairingCode}</Text>
            </View>
            <Text style={[styles.copy, { color: palette.secondary }]}>{t('请核对网页上的对照码。仅确认你本人发起的登录。', 'Match the code on your browser and approve only a sign-in you started.')}</Text>
            <Action label={approving ? t('确认中', 'Confirming') : t('确认登录', 'Confirm sign-in')}
              disabled={approving} onPress={() => void approve(scanner.challenge)} />
          </>}
          {scanner.step === 'approved' && <>
            <Feedback message={t('已确认。请回到原来的浏览器。', 'Approved. Return to the browser where you started.')}/>
            <Action label={t('完成', 'Done')} onPress={close} />
          </>}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 8 },
  content: { gap: 18, width: '100%', maxWidth: 520, alignSelf: 'center', padding: 20 },
  title: { fontSize: 22, fontWeight: '700' },
  copy: { fontSize: 15, lineHeight: 22 },
  camera: { aspectRatio: 1, width: '100%', overflow: 'hidden', borderRadius: 16 },
  details: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 8 },
});
