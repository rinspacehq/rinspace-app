import { useFocusEffect } from '@react-navigation/native';
import { writingTarget } from './writing';
import type { WritingTarget } from './writing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Action, Feedback, t, usePalette } from '../inner/ui';
import { postSnippet } from '../inner/postSnippet';
import { FeedTabs } from '../inner/Timeline';
import { AccountAvatar } from '../shell/AccountAvatar';
import { AccountPage, AccountRow } from '../shell/AccountSettings';
import { myContentPage, outerProfileAvatar } from './api';
import type { PublicEntry } from './api';
import type { useOuterProfile } from './useProfile';

const categories = [
  { key: 'blog' as const, text: t('文章', 'Articles') },
  { key: 'book' as const, text: t('书籍', 'Books') },
];
const batchSize = 20;

export function OuterAccount({ view, token, accountId, name, identity, signIn, open, openEditor, openCreator, openWeb, openEdit, openBookmarks }: {
  view: 'profile' | 'creator';
  token?: string;
  accountId?: string;
  name?: string;
  identity: ReturnType<typeof useOuterProfile>;
  signIn: () => void;
  open: (item: PublicEntry) => void;
  openEditor: (target?: WritingTarget) => void;
  openCreator: () => void;
  openWeb: (path: string) => void;
  openEdit: () => void;
  openBookmarks: () => void;
}) {
  const palette = usePalette();
  const creator = view === 'creator';
  const { profile } = identity;
  const username = profile?.username;
  const [type, setType] = useState<'blog' | 'book'>('blog');
  const [items, setItems] = useState<PublicEntry[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failedPage, setFailedPage] = useState<number>();
  const operation = useRef<AbortController | null>(null);

  const load = useCallback(async (next: number) => {
    if (!creator || !token || !username) return;
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    setLoading(true);
    setFailedPage(undefined);
    try {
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
  }, [creator, token, type, username]);

  useFocusEffect(useCallback(() => {
    setItems([]);
    setPage(0);
    setMore(false);
    void load(1);
    return () => operation.current?.abort();
  }, [load]));

  const displayName = profile?.display_name || name;
  const bio = profile?.bio ? postSnippet(profile.bio) : '';
  return <AccountPage testID={creator ? 'rinspace-native-creator' : 'rinspace-native-outer-profile'}
    refresh={token ? () => void (creator && username ? load(1) : identity.reload()) : undefined}
    loading={creator ? loading && page > 0 : !!profile && identity.state === 'loading'}>
    {!creator && accountId && <View style={[styles.identity, { backgroundColor: palette.surface }]}>
      <AccountAvatar name={displayName} uri={outerProfileAvatar(profile)} size={72} />
      <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>{displayName || t('个人账户', 'Your account')}</Text>
      {profile?.username && <Text style={{ color: palette.secondary }}>@{profile.username}</Text>}
      {!!bio && <Text style={[styles.bio, { color: palette.text }]}>{bio}</Text>}
    </View>}
    {creator && <AccountRow label={t('写文章或书籍', 'Write an article or book')} icon="edit-3" onPress={() => openEditor()} testID="rinspace-creator-write" />}
    {!token && <View>
      <Feedback message={t('登录表世界账户后查看', 'Sign in with your outer-world account to continue')} />
      <Action label={t('登录', 'Sign in')} onPress={signIn} />
    </View>}
    {!!token && creator && !!username && <>
      <FeedTabs tabs={categories} selected={type} onSelect={setType} />
      {items.map(item => {
        const published = item.status === 'published';
        const editable = writingTarget(item, accountId);
        return <AccountRow key={item.id} label={item.book?.bookTitle || item.title}
          detail={published ? t('已发布', 'Published') : item.status === 'draft' ? t('草稿', 'Draft') : undefined}
          icon={item.type === 'book' ? 'book-open' : 'file-text'} web={!published && !editable}
          onPress={() => {
            if (published) open(item);
            else if (editable) openEditor(editable);
            else openWeb('/creator?view=content');
          }} />;
      })}
      {!loading && !failedPage && page > 0 && items.length === 0 && <Feedback message={t('还没有作品', 'No publications yet')} />}
      {more && !loading && !failedPage && <Action label={t('加载更多', 'Load more')} onPress={() => void load(page + 1)} />}
    </>}
    {(loading || (!profile && identity.state === 'loading')) && <Feedback loading />}
    {!profile && identity.state === 'failed' && <Feedback message={t('暂时无法读取个人资料', 'Couldn’t load your profile')}
      retry={() => void identity.reload()} />}
    {failedPage && <Feedback message={t('暂时无法读取，请重试', 'Couldn’t load. Try again.')}
      retry={() => void load(failedPage)} />}
    {!!token && !creator && <>
      {profile && <AccountRow label={t('编辑资料', 'Edit profile')} icon="edit-2" onPress={openEdit} />}
      <AccountRow label={t('创作中心', 'Creator center')} icon="edit-3" onPress={openCreator} />
      <AccountRow label={t('收藏', 'Bookmarks')} icon="bookmark" onPress={openBookmarks} />
    </>}
    {creator && <AccountRow label={t('网页创作管理', 'Manage on the web')} icon="bar-chart-2" web onPress={() => openWeb('/creator?view=content')} />}
  </AccountPage>;
}

const styles = StyleSheet.create({
  identity: { alignItems: 'center', borderRadius: 14, padding: 20, gap: 6 },
  name: { fontSize: 22, fontWeight: '700', textAlign: 'center' },
  bio: { fontSize: 15, lineHeight: 20, textAlign: 'center' },
});
