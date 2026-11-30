import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { accountConnections, ApiError, secureUrl } from './api';
import type { Account, AccountConnection } from './api';
import { Action, Feedback, t, usePalette } from './ui';

export function AccountConnections({ id, acct, kind, token, open, authenticate }: {
  id: string; acct: string; kind: AccountConnection; token?: string;
  open: (acct: string) => void; authenticate: () => void;
}) {
  const palette = usePalette();
  const [items, setItems] = useState<Account[]>();
  const [next, setNext] = useState<string>();
  const [loading, setLoading] = useState<'first' | 'more'>();
  const [error, setError] = useState<{ status: number; cursor?: string }>();
  const pending = useRef<AbortController | undefined>(undefined);

  const load = useCallback(async (cursor?: string) => {
    if (cursor && pending.current) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(cursor ? 'more' : 'first');
    setError(undefined);
    try {
      const result = await accountConnections(id, kind, cursor, controller.signal, token);
      if (controller.signal.aborted) return;
      setItems(previous => cursor ? [...new Map([...(previous ?? []), ...result.accounts].map(account => [account.id, account])).values()] : result.accounts);
      setNext(result.next);
    } catch (failure) {
      if (!controller.signal.aborted) setError({ status: failure instanceof ApiError ? failure.status : 0, cursor });
    } finally {
      if (pending.current === controller) {
        pending.current = undefined;
        setLoading(undefined);
      }
    }
  }, [id, kind, token]);

  useEffect(() => {
    setItems(undefined);
    setNext(undefined);
    void load();
    return () => {
      pending.current?.abort();
      pending.current = undefined;
    };
  }, [load]);

  const unavailable = error?.status === 403 || error?.status === 404;
  const needsLogin = error?.status === 401;

  return <FlatList testID="rinspace-account-connections" data={items} keyExtractor={account => account.id}
    refreshing={Boolean(items && loading === 'first')} onRefresh={() => { void load(); }}
    style={{ backgroundColor: palette.background }} contentContainerStyle={styles.list}
    ListHeaderComponent={<Text style={[styles.heading, { color: palette.secondary }]}>@{acct}</Text>}
    renderItem={({ item }) => {
      const avatar = secureUrl(item.avatar_static);
      return <Pressable accessibilityRole="button" testID={`rinspace-connection-${item.id}`} onPress={() => open(item.acct)}
        style={({ pressed }) => [styles.row, { borderBottomColor: palette.line, backgroundColor: pressed ? palette.background : palette.surface }]}>
        {avatar ? <Image source={{ uri: avatar }} style={[styles.avatar, { backgroundColor: palette.background }]} /> :
          <View style={[styles.avatar, styles.placeholder, { backgroundColor: palette.background }]}>
            <Feather name="user" size={20} color={palette.secondary} />
          </View>}
        <View style={styles.names}>
          <Text numberOfLines={1} style={{ color: palette.text, fontWeight: '700', fontSize: 16 }}>{item.display_name || item.username}</Text>
          <Text numberOfLines={1} style={{ color: palette.secondary }}>@{item.acct}</Text>
        </View>
        <Feather name="chevron-right" size={18} color={palette.secondary} />
      </Pressable>;
    }}
    ListEmptyComponent={error ? undefined : !items ? <Feedback loading /> : <Feedback
      message={kind === 'followers' ? t('暂无可显示的关注者', 'No followers to show') : t('暂无可显示的关注', 'No following accounts to show')} />}
    ListFooterComponent={error ? <Feedback message={unavailable ? t('该名单不可查看', 'This list isn’t available')
      : needsLogin ? t('请登录后查看', 'Sign in to view this list') : t('暂时无法加载名单', 'Couldn’t load the list')}
      retry={unavailable ? undefined : needsLogin ? authenticate : () => { void load(error.cursor); }} />
      : loading === 'more' ? <Feedback loading /> : next ? <View style={styles.more}>
        <Action label={t('加载更多', 'Load more')} disabled={Boolean(loading)} onPress={() => { void load(next); }} />
      </View> : undefined} />;
}

const styles = StyleSheet.create({
  list: { width: '100%', maxWidth: 700, alignSelf: 'center', paddingBottom: 15 },
  heading: { paddingHorizontal: 16, paddingVertical: 10, fontSize: 14 },
  row: { minHeight: 64, paddingHorizontal: 16, paddingVertical: 9, alignItems: 'center', flexDirection: 'row',
    gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  placeholder: { justifyContent: 'center', alignItems: 'center' },
  names: { flex: 1, minWidth: 0, gap: 4 },
  more: { paddingVertical: 12 },
});
