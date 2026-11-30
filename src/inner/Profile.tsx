import Feather from '@expo/vector-icons/Feather';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { ApiError, request, secureUrl } from './api';
import type { Account, AccountConnection, ProfileView, StatusFeed } from './api';
import type { InnerSession } from './auth';
import { PostText } from './PostText';
import { ReplyEntry } from './ReplyEntry';
import { signIn } from './Screen';
import type { StackNav } from './Screen';
import { FeedTabs, Timeline } from './Timeline';
import { Action, Feedback, t, usePalette } from './ui';

type Relationship = { following: boolean; requested: boolean };
type FollowState = 'loading' | 'idle' | 'saving' | 'failed' | 'expired';

type SocialPage = {
  auth: InnerSession;
  navigation: StackNav;
  onLink: (url: string) => void;
};

const number = new Intl.NumberFormat();
const tabs: { key: ProfileView; text: string }[] = [
  { key: 'posts', text: t('推文', 'Posts') },
  { key: 'replies', text: t('推文和回复', 'Posts & replies') },
  { key: 'media', text: t('媒体', 'Media') },
];

function SocialTimeline({ auth, navigation, onLink, feed, active = true, header }: SocialPage & {
  feed: StatusFeed; active?: boolean; header?: ReactElement;
}) {
  const reply = useContext(ReplyEntry);
  return <Timeline key={auth.session?.account.id ?? 'guest'} feed={feed} active={active} header={header}
    token={auth.session?.token} accountId={auth.session?.account.id}
    onOpen={id => navigation.push('Thread', { id })}
    onReply={reply}
    onLink={onLink}
    onPhotos={(photos, selectedId) => navigation.push('Photos', { photos, selectedId })}
    requireAccount={() => signIn(auth)}
    reauthenticate={() => signIn(auth)} />;
}

export function Topic({ name, ...props }: SocialPage & { name: string }) {
  const feed = useMemo((): StatusFeed => ({ kind: 'tag', name }), [name]);
  return <View style={styles.page}><SocialTimeline {...props} feed={feed} /></View>;
}

export function Profile({ acct, ...props }: SocialPage & { acct: string }) {
  const [account, setAccount] = useState<Account>();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setMissing(false);
    const query = new URLSearchParams({ acct });
    void request<Account>(`/api/v1/accounts/lookup?${query}`, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setAccount(value);
    }).catch(error => {
      if (!controller.signal.aborted) setMissing(error instanceof ApiError && error.status === 404);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [acct, attempt]);

  if (!account) return <Feedback loading={loading} message={loading ? undefined : missing
    ? t('找不到这位用户', 'Account not found') : t('个人主页暂时加载不了', 'Couldn’t load the profile')}
    retry={loading || missing ? undefined : () => setAttempt(value => value + 1)} />;

  return <ProfileFeeds key={account.id} account={account} {...props} />;
}

function ProfileFeeds({ account, ...props }: SocialPage & { account: Account }) {
  const palette = usePalette();
  const [selected, select] = useState<ProfileView>('posts');
  const banner = secureUrl(account.header_static);
  const avatar = secureUrl(account.avatar_static);
  const visibleTabs = account.show_media === false ? tabs.filter(tab => tab.key !== 'media') : tabs;
  const feeds = useMemo(() => Object.fromEntries(tabs.map(({ key }) =>
    [key, { kind: 'profile', id: account.id, view: key } satisfies StatusFeed])) as Record<ProfileView, StatusFeed>, [account.id]);
  const active = account.show_media === false && selected === 'media' ? 'posts' : selected;
  const follow = useFollowAction(props.auth, account.id);
  const counts: { name: string; value?: number; kind?: AccountConnection }[] = [
    { name: t('正在关注', 'Following'), value: account.following_count, kind: 'following' },
    { name: t('关注者', 'Followers'), value: account.followers_count, kind: 'followers' },
    { name: t('推文', 'Posts'), value: account.statuses_count },
  ];
  const header = <View>
    {banner && <Image source={{ uri: banner }} style={[styles.banner, { backgroundColor: palette.line }]}
      accessibilityLabel={account.header_description || undefined} accessible={Boolean(account.header_description)} />}
    <View style={styles.profile}>
      <View style={styles.identity}>
        {avatar ? <Image style={styles.avatar} source={{ uri: avatar }} /> :
          <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: palette.line }]}>
            <Feather name="user" size={25} color={palette.text} />
          </View>}
        <View style={styles.nameBlock}>
          <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>{account.display_name || account.username}</Text>
          <Text style={{ color: palette.secondary }}>@{account.acct}</Text>
        </View>
      </View>
      {account.note ? <PostText html={account.note} onLink={props.onLink} selectable style={styles.bio} /> : null}
      <View style={styles.counts}>
        {counts.map(({ name, value, kind }) => {
          if (value === undefined) return null;
          const label = <Text style={{ color: kind ? palette.accent : palette.secondary }}>
            <Text style={{ color: palette.text, fontWeight: '700' }}>{number.format(value)}</Text> {name}
          </Text>;
          return kind ? <Pressable key={name} accessibilityRole="button" testID={`rinspace-profile-${kind}`}
            onPress={() => props.navigation.push('AccountConnections', { id: account.id, acct: account.acct, kind })}
            style={({ pressed }) => [styles.count, { opacity: pressed ? 0.6 : 1 }]}>
            {label}
          </Pressable> : <View key={name} style={styles.count}>{label}</View>;
        })}
      </View>
      {follow}
    </View>
    <FeedTabs tabs={visibleTabs} selected={active} onSelect={select} />
  </View>;

  return <View style={[styles.page, { backgroundColor: palette.background }]}>
    {visibleTabs.map(({ key }) => <SocialTimeline key={key} {...props} feed={feeds[key]} active={key === active} header={header} />)}
  </View>;
}

function useFollowAction(auth: InnerSession, id: string) {
  const palette = usePalette();
  const own = auth.session?.account.id === id;
  const token = own ? undefined : auth.session?.token;
  const [relationship, setRelationship] = useState<Relationship>();
  const [state, setState] = useState<FollowState>('loading');
  const [attempt, setAttempt] = useState(0);
  const operation = useRef<AbortController | null>(null);
  const path = `/api/v1/accounts/${encodeURIComponent(id)}`;
  const query = new URLSearchParams({ 'id[]': id }).toString();

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setState('loading');
    void request<Relationship[]>(`/api/v1/accounts/relationships?${query}`, { signal: controller.signal }, token)
      .then(result => {
        if (controller.signal.aborted) return;
        setRelationship(result[0]);
        setState(result.length ? 'idle' : 'failed');
      }).catch(error => {
        if (!controller.signal.aborted) setState(error instanceof ApiError && error.status === 401 ? 'expired' : 'failed');
      });
    return () => controller.abort();
  }, [attempt, query, token]);
  useEffect(() => () => operation.current?.abort(), [token]);

  if (own) return null;
  if (!token) return <Action label={t('关注', 'Follow')} onPress={() => signIn(auth)} disabled={Boolean(auth.busy)} />;

  const alreadyFollowing = relationship?.following || relationship?.requested;
  const label = state === 'loading' ? t('正在加载关注状态…', 'Checking follow status…')
    : state === 'saving' ? t('正在更新…', 'Updating…')
    : relationship?.following ? t('取消关注', 'Unfollow')
    : relationship?.requested ? t('取消关注申请', 'Cancel follow request') : t('关注', 'Follow');

  async function change() {
    if (operation.current || state !== 'idle' || !token) return;
    const controller = new AbortController();
    operation.current = controller;
    setState('saving');
    try {
      const result = await request<Relationship>(`${path}/${alreadyFollowing ? 'unfollow' : 'follow'}`,
        { method: 'POST', signal: controller.signal }, token);
      if (!controller.signal.aborted) {
        setRelationship(result);
        setState('idle');
      }
    } catch (error) {
      if (!controller.signal.aborted) setState(error instanceof ApiError && error.status === 401 ? 'expired' : 'failed');
    } finally {
      operation.current = null;
    }
  }

  if (state === 'expired') return <Action label={t('重新登录', 'Sign in again')} onPress={() => signIn(auth)} disabled={Boolean(auth.busy)} />;
  if (state === 'failed') return <Pressable accessibilityRole="button" onPress={() => setAttempt(value => value + 1)} style={styles.stateButton}>
    <Text style={{ color: palette.accent }}>{t('关注状态暂时无法更新，重试', 'Couldn’t update follow status. Retry.')}</Text>
  </Pressable>;

  return <Action label={label} onPress={() => void change()} disabled={state !== 'idle'} />;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  banner: { width: '100%', height: 118 },
  profile: { padding: 16, gap: 12 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 58, height: 58, borderRadius: 29 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  nameBlock: { flex: 1, gap: 3 },
  name: { fontSize: 22, fontWeight: '700' },
  bio: { fontSize: 15, lineHeight: 21 },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  count: { minHeight: 44, justifyContent: 'center' },
  stateButton: { alignSelf: 'center', minHeight: 44, justifyContent: 'center' },
});
