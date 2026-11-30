import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Action, Feedback, t, usePalette } from '../inner/ui';
import { postSnippet } from '../inner/postSnippet';
import { FeedTabs } from '../inner/Timeline';
import { AccountPage, AccountRow } from '../shell/AccountSettings';
import { fromSite, myContentPage, outerAccountProfile } from './api';
import type { OuterAccountProfile, PublicEntry } from './api';

const categories = [
  { key: 'blog' as const, text: t('文章', 'Articles') },
  { key: 'book' as const, text: t('书籍', 'Books') },
];
const batchSize = 20;

export function OuterAccount({ view, token, accountId, name, signIn, open, openEditor, openCreator, openWeb }: {
  view: 'profile' | 'creator';
  token?: string;
  accountId?: string;
  name?: string;
  signIn: () => void;
  open: (item: PublicEntry) => void;
  openEditor: (id?: string) => void;
  openCreator: () => void;
  openWeb: (path: string) => void;
}) {
  const palette = usePalette();
  const creator = view === 'creator';
  const [profile, setProfile] = useState<OuterAccountProfile>();
  const [type, setType] = useState<'blog' | 'book'>('blog');
  const [items, setItems] = useState<PublicEntry[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failedPage, setFailedPage] = useState<number>();
  const operation = useRef<AbortController | null>(null);

  const load = useCallback(async (next: number, username?: string) => {
    if (!token || !accountId) return;
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    setLoading(true);
    setFailedPage(undefined);
    try {
      if (!username) {
        const identity = await outerAccountProfile(token, signal);
        if (!identity || identity.id !== accountId) throw new Error('Could not load the signed-in profile');
        if (signal.aborted) return;
        setProfile(identity);
        if (!creator) return;
        username = identity.username;
      }
      if (!username) throw new Error('Missing creator username');
      const result = await myContentPage(token, next, batchSize, signal, { type, username });
      if (signal.aborted) return;
      setItems(current => next === 1 ? result : [...new Map([...current, ...result].map(item => [item.id, item])).values()]);
      setMore(result.length === batchSize);
      setPage(next);
    } catch {
      if (!signal.aborted) setFailedPage(next);
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setLoading(false);
      }
    }
  }, [accountId, creator, token, type]);

  useEffect(() => {
    setItems([]);
    setPage(0);
    setMore(false);
    void load(1);
    return () => operation.current?.abort();
  }, [load]);

  const displayName = profile?.display_name || name;
  const avatar = profile?.avatar?.custom || profile?.avatar?.gravatar;
  const avatarUrl = avatar ? fromSite(avatar) : undefined;
  const bio = profile?.bio ? postSnippet(profile.bio) : '';
  return <AccountPage testID={creator ? 'rinspace-native-creator' : 'rinspace-native-outer-profile'}
    refresh={token ? () => void load(1) : undefined} loading={loading && page > 0}>
    {!creator && accountId && <View style={[styles.identity, { backgroundColor: palette.surface }]}>
      <View style={[styles.avatar, { backgroundColor: palette.line }]}>
        {avatarUrl ? <Image source={{ uri: avatarUrl }} style={styles.avatarImage} /> :
          <Feather name="user" size={28} color={palette.secondary} />}
      </View>
      <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>{displayName || t('个人账户', 'Your account')}</Text>
      {profile?.username && <Text style={{ color: palette.secondary }}>@{profile.username}</Text>}
      {!!bio && <Text style={[styles.bio, { color: palette.text }]}>{bio}</Text>}
    </View>}
    {creator && <AccountRow label={t('写文章', 'Write article')} icon="edit-3" onPress={() => openEditor()} testID="rinspace-creator-write" />}
    {!token && <View>
      <Feedback message={t('登录表世界账户后查看', 'Sign in with your outer-world account to continue')} />
      <Action label={t('登录', 'Sign in')} onPress={signIn} />
    </View>}
    {!!token && creator && <>
      <FeedTabs tabs={categories} selected={type} onSelect={setType} />
      {items.map(item => {
        const published = item.status === 'published';
        const editable = item.type === 'blog' && item.editor === 'markdown';
        return <AccountRow key={item.id} label={item.book?.bookTitle || item.title}
          detail={published ? t('已发布', 'Published') : item.status === 'draft' ? t('草稿', 'Draft') : undefined}
          icon={item.type === 'book' ? 'book-open' : 'file-text'} web={!published && !editable}
          onPress={() => {
            if (published) open(item);
            else if (editable) openEditor(item.id);
            else openWeb('/creator?view=content');
          }} />;
      })}
      {!loading && !failedPage && page > 0 && items.length === 0 && <Feedback message={t('还没有作品', 'No publications yet')} />}
      {more && !loading && !failedPage && <Action label={t('加载更多', 'Load more')} onPress={() => void load(page + 1, profile?.username)} />}
    </>}
    {loading && <Feedback loading />}
    {failedPage && <Feedback message={t('暂时无法读取，请重试', 'Couldn’t load. Try again.')}
      retry={() => void load(failedPage, failedPage > 1 ? profile?.username : undefined)} />}
    {!!token && !creator && <AccountRow label={t('创作中心', 'Creator center')} icon="edit-3" onPress={openCreator} />}
    <AccountRow label={creator ? t('网页创作管理', 'Manage on the web') : t('网页个人中心', 'Web account page')}
      icon={creator ? 'bar-chart-2' : 'user'} web onPress={() => openWeb(creator ? '/creator?view=content' : '/me')} />
  </AccountPage>;
}

const styles = StyleSheet.create({
  identity: { alignItems: 'center', borderRadius: 14, padding: 20, gap: 6 },
  avatar: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  name: { fontSize: 22, fontWeight: '700', textAlign: 'center' },
  bio: { fontSize: 15, lineHeight: 20, textAlign: 'center' },
});
