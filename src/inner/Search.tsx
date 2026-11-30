import Feather from '@expo/vector-icons/Feather';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Image, Keyboard, Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError, searchInner, secureUrl } from './api';
import type { InnerSession } from './auth';
import { nativeTarget } from '../nativeLinks';
import { ReplyEntry } from './ReplyEntry';
import { signIn } from './Screen';
import type { StackNav } from './Screen';
import { Discover } from './Discover';
import type { DiscoveryMode } from './Discover';
import { postSnippet } from './postSnippet';
import { FeedTabs, Timeline } from './Timeline';
import { Action, Feedback, IconButton, t, usePalette } from './ui';

type Filter = 'all' | 'accounts' | 'statuses' | 'topics';
type Group = Exclude<Filter, 'all'>;
type Result = { title: string; subtitle?: string; avatar?: string } & (
  { kind: 'profile'; acct: string } | { kind: 'post'; id: string } | { kind: 'topic'; name: string }
);

const tabs: { key: Filter; text: string }[] = [
  { key: 'all', text: t('全部', 'All') },
  { key: 'statuses', text: t('推文', 'Posts') },
  { key: 'accounts', text: t('用户', 'People') },
  { key: 'topics', text: t('话题', 'Topics') },
];

const discovery: { key: DiscoveryMode | 'trending'; text: string }[] = [
  { key: 'trending', text: t('热门推文', 'Trending posts') },
  { key: 'topics', text: t('话题', 'Topics') },
  { key: 'news', text: t('新闻', 'News') },
];

export function InnerSearch({ auth, navigation, accountAction, active = true, onLink }: {
  auth: InnerSession; navigation: StackNav; accountAction?: ReactNode; active?: boolean; onLink: (url: string) => void;
}) {
  const palette = usePalette();
  const reply = useContext(ReplyEntry);
  const token = auth.session?.token;
  const accountId = auth.session?.account.id;
  const recentKey = `@rinspace/inner-search/${accountId ?? 'guest'}`;
  const [recent, setRecent] = useState<{ key: string; items: string[] }>();
  const recentItems = recent?.key === recentKey ? recent.items : [];
  const [discoverMode, selectDiscover] = useState<DiscoveryMode | 'trending'>('trending');
  const [input, setInput] = useState('');
  const [filter, select] = useState<Filter>('all');
  const [query, submit] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ data: Awaited<ReturnType<typeof searchInner>>; token?: string }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<'login' | 'network'>();

  useEffect(() => {
    let current = true;
    void AsyncStorage.getItem(recentKey).then(raw => {
      const stored: unknown = raw ? JSON.parse(raw) : [];
      const items = Array.isArray(stored) ? stored.filter((item): item is string =>
        typeof item === 'string' && item.length > 0 && item.length <= 100).slice(0, 3) : [];
      if (current) setRecent(previous => previous?.key === recentKey ? previous : { key: recentKey, items });
    }).catch(() => undefined);
    return () => { current = false; };
  }, [recentKey]);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    setLoading(true);
    setError(undefined);
    void searchInner(query, controller.signal, token).then(value => {
      if (!controller.signal.aborted) setResult({ data: value, token });
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof ApiError && failure.status === 401 && token ? 'login' : 'network');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [attempt, query, token]);

  const sections = useMemo(() => {
    if (!result || result.token !== token) return [];
    const data = result.data;
    const groups: { kind: Group; title: string; data: Result[] }[] = [
      { kind: 'accounts', title: t('用户', 'People'), data: data.accounts.map(account => ({ kind: 'profile', acct: account.acct,
        title: account.display_name || account.username, subtitle: `@${account.acct}`, avatar: secureUrl(account.avatar_static) })) },
      { kind: 'statuses', title: t('推文', 'Posts'), data: data.statuses.map(post => ({ kind: 'post', id: post.id,
        title: post.spoiler_text || postSnippet(post.content) || t('查看推文', 'Open post'), subtitle: post.account.display_name || post.account.acct })) },
      { kind: 'topics', title: t('话题', 'Topics'), data: data.hashtags.map(topic => ({ kind: 'topic', name: topic.name, title: `#${topic.name}` })) },
    ];
    return groups.filter(group => group.data.length && (filter === 'all' || filter === group.kind));
  }, [filter, result, token]);

  function saveRecent(items: string[]) {
    setRecent({ key: recentKey, items });
    void AsyncStorage.setItem(recentKey, JSON.stringify(items)).catch(() => undefined);
  }

  function search(value = input) {
    const text = value.trim();
    if (!text) return;
    Keyboard.dismiss();
    const target = nativeTarget(text);
    if (target?.screen === 'Thread') {
      navigation.push('Thread', { id: target.id });
      return;
    }
    const keyword = text.slice(0, 100);
    setInput(keyword);
    saveRecent([keyword, ...recentItems.filter(item => item !== keyword)].slice(0, 3));
    if (keyword !== query) setResult(undefined);
    submit(keyword);
    setAttempt(value => value + 1);
  }

  function open(item: Result) {
    if (item.kind === 'profile') navigation.push('Profile', { acct: item.acct });
    else if (item.kind === 'topic') navigation.push('InnerTopic', { name: item.name });
    else navigation.push('Thread', { id: item.id });
  }

  const signInNotice = !token && filter === 'statuses' && Boolean(query);
  const status = loading ? <Feedback loading /> : error ? <Feedback
    message={error === 'login' ? t('登录已失效，请重新登录', 'Sign in again to continue') : t('暂时无法搜索，请重试', 'Search is unavailable')}
    retry={error === 'login' ? () => signIn(auth) : () => setAttempt(value => value + 1)} /> :
    signInNotice ? <View style={styles.signIn}>
      <Text style={{ color: palette.secondary }}>{t('登录后可以搜索推文', 'Sign in to search posts')}</Text>
      <Action label={t('登录', 'Sign in')} onPress={() => signIn(auth)} disabled={Boolean(auth.busy)} />
    </View> : query ? <Feedback message={t('没有找到内容', 'No results')} /> : undefined;

  return <View style={{ flex: 1 }}>
    <View style={styles.search}>
      <TextInput style={[styles.input, { color: palette.text, borderColor: palette.line, backgroundColor: palette.surface }]}
        value={input} onChangeText={setInput} placeholder={t('搜索推文、用户、话题', 'Search posts, people and topics')}
        placeholderTextColor={palette.secondary} accessibilityLabel={t('搜索词', 'Search query')}
        returnKeyType="search" autoFocus={!accountAction} maxLength={2048} onSubmitEditing={() => search()} />
      {query && <IconButton name="x" label={t('清除搜索', 'Clear search')}
        onPress={() => { setInput(''); submit(''); setResult(undefined); select('all'); }} />}
      <IconButton name="search" filled label={t('搜索', 'Search')} disabled={!input.trim()} onPress={() => search()} testID="rinspace-inner-run-search" />
      {accountAction}
    </View>
    {!query && accountAction ? <>
      {recentItems.length > 0 && <View style={styles.recent}>
        <View style={styles.recentHeading}>
          <Text style={{ color: palette.text, fontWeight: '600' }}>{t('最近搜索', 'Recent searches')}</Text>
          <Pressable accessibilityRole="button" onPress={() => saveRecent([])} style={styles.clearRecent}>
            <Text style={{ color: palette.accent }}>{t('清除', 'Clear')}</Text>
          </Pressable>
        </View>
        <View style={styles.chips}>{recentItems.map(item => <Pressable key={item} accessibilityRole="button"
          onPress={() => search(item)} style={[styles.chip, { backgroundColor: palette.surface, borderColor: palette.line }]}>
          <Text numberOfLines={1} style={{ color: palette.text }}>{item}</Text>
        </Pressable>)}</View>
      </View>}
      <FeedTabs tabs={discovery} selected={discoverMode} onSelect={selectDiscover} />
      <View style={{ flex: 1 }}>
        <Timeline feed="trending" active={active && discoverMode === 'trending'} accountId={accountId} token={token}
          onOpen={id => navigation.push('Thread', { id })} onReply={reply}
          onLink={onLink} onPhotos={(photos, selectedId) => navigation.push('Photos', { photos, selectedId })}
          requireAccount={() => signIn(auth)} reauthenticate={() => signIn(auth)} />
        {(['topics', 'news'] as const).map(key => <Discover key={key} mode={key} active={active && discoverMode === key}
          openTopic={name => navigation.push('InnerTopic', { name })} openTrending={() => selectDiscover('trending')} />)}
      </View>
    </> : <>
    {query && <FeedTabs tabs={tabs} selected={filter} onSelect={select} />}
    <SectionList sections={sections} keyboardShouldPersistTaps="handled"
      keyExtractor={item => item.kind === 'profile' ? `profile:${item.acct}` : item.kind === 'topic' ? `topic:${item.name}` : `post:${item.id}`}
      renderSectionHeader={filter === 'all' ? ({ section }) => <Text accessibilityRole="header" style={[styles.section,
        { color: palette.secondary, backgroundColor: palette.background }]}>{section.title}</Text> : undefined}
      renderItem={({ item }) => <Pressable accessibilityRole="button" testID={`rinspace-search-result-${item.kind}`} onPress={() => open(item)}
        style={({ pressed }) => [styles.row, { backgroundColor: pressed ? palette.background : palette.surface, borderBottomColor: palette.line }]}>
        {item.avatar ? <Image source={{ uri: item.avatar }} style={styles.avatar} /> : null}
        <View style={styles.result}>
          <Text numberOfLines={3} style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>{item.title}</Text>
          {item.subtitle ? <Text numberOfLines={1} style={{ color: palette.secondary }}>{item.subtitle}</Text> : null}
        </View>
        <Feather name="chevron-right" color={palette.secondary} size={18} />
      </Pressable>}
      ListEmptyComponent={status} ListFooterComponent={sections.length && error ? status : undefined} />
    </>}
  </View>;
}

const styles = StyleSheet.create({
  search: { margin: 12, flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { flex: 1, minWidth: 0, minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 13, fontSize: 16 },
  recent: { paddingHorizontal: 14, paddingBottom: 8 },
  recentHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  clearRecent: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  chips: { flexDirection: 'row', gap: 7 },
  chip: { maxWidth: '32%', minHeight: 44, paddingHorizontal: 11, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 20 },
  section: { paddingHorizontal: 16, paddingVertical: 9, fontWeight: '600' },
  row: { minHeight: 56, gap: 12, padding: 16, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  result: { flex: 1, gap: 4 },
  avatar: { width: 38, height: 38, borderRadius: 19 },
  signIn: { alignItems: 'center', padding: 24, gap: 12 },
});
