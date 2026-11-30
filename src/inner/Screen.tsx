import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FeedPicker, PageHeader } from '../shell/layout';
import type { AccountConnection, Feed, Status } from './api';
import { chooseInnerFeed } from './api';
import type { InnerSession } from './auth';
import type { BrowseKind } from '../outer/Browse';
import type { CommentTarget } from '../outer/commentApi';
import type { PostPhoto } from './photos';
import type { World } from '../shell/navigation';
import { postSnippet } from './postSnippet';
import type { ReplyTarget } from './reply';
import { Timeline } from './Timeline';
import { t, usePalette } from './ui';

export type Routes = {
  Inner: undefined;
  Article: { id: string };
  Comments: CommentTarget & { title: string; authorUid?: string };
  BookReader: { id: string; chapter?: string };
  ArticleEditor: { id?: string; legacyOwner?: string } | undefined;
  MarkdownPublish: { id?: string } | undefined;
  Bookmarks: undefined;
  Profile: { acct: string };
  AccountConnections: { id: string; acct: string; kind: AccountConnection };
  InnerTopic: { name: string };
  AppInfo: undefined;
  RecentArticles: undefined;
  OuterProfile: undefined;
  CreatorCenter: undefined;
  AppSettings: { world: World };
  Graph: undefined;
  Browse: { kind: BrowseKind; tagId?: string; title?: string };
  Thread: { id: string };
  Compose: { reply?: ReplyTarget };
  EditPost: { id: string };
  Web: { url: string };
  Photos: { photos: PostPhoto[]; selectedId: string };
};

export type StackNav = NativeStackScreenProps<Routes, 'Inner'>['navigation'];

const loggedOutTabs: { key: Feed; text: string }[] = [
  { key: 'trending', text: t('当前热门', 'Trending') },
  { key: 'live', text: t('实时动态', 'Live feed') },
];
const loggedInTabs: { key: Feed; text: string }[] = [
  loggedOutTabs[0],
  { key: 'following', text: t('关注', 'Following') },
  loggedOutTabs[1],
];

export function signIn(auth: InnerSession, after?: () => void) {
  void auth.signIn().then(ok => { if (ok) after?.(); });
}

export function openComposer(navigation: Pick<StackNav, 'push'>, auth: InnerSession, status?: Status) {
  const reply: ReplyTarget | undefined = status && {
    id: status.id, visibility: status.visibility, account: status.account,
    preview: status.spoiler_text || postSnippet(status.content) ||
      (status.media_attachments.length ? t('媒体附件', 'Media attachments') :
        status.poll ? t('投票', 'Poll') : status.quote ? t('引用推文', 'Quoted post') : ''),
  };
  const open = () => navigation.push('Compose', { reply });
  if (auth.session) open();
  else signIn(auth, open);
}

export function InnerScreen({ navigation, auth, onLink, posted, visible, accountAction }: {
  navigation: StackNav;
  auth: InnerSession;
  onLink: (url: string) => void;
  visible: boolean;
  accountAction: ReactNode;
  posted?: Status;
}) {
  const palette = usePalette();
  const [selection, setSelection] = useState<Feed>();
  const account = auth.session?.account;
  const selected = chooseInnerFeed(selection, Boolean(account));
  const options = account ? loggedInTabs : loggedOutTabs;

  return (
    <View style={styles.page}>
      <PageHeader leading={<FeedPicker options={options} value={selected} select={setSelection} align="left"
        testID="rinspace-inner-feed-picker" />}>
        {accountAction}
      </PageHeader>
      {auth.error && (
        <View style={[styles.accountError, { borderBottomColor: palette.line }]}>
          <Text style={{ color: palette.secondary, flex: 1 }} accessibilityLiveRegion="polite">
            {t('账户暂时无法连接', 'Couldn’t connect to your account')}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => {
            if (auth.error === 'login') signIn(auth);
            else if (auth.error === 'logout') void auth.signOut();
            else void auth.restore();
          }}>
            <Text style={{ color: palette.accent }}>{t('重试', 'Retry')}</Text>
          </Pressable>
        </View>
      )}
      <View style={styles.page}>
        {options.map(({ key }) => (
          <Timeline key={`${account?.id ?? 'guest'}:${key}`} feed={key} active={visible && key === selected}
            bottomSpace={16} token={auth.session?.token}
            onOpen={id => navigation.push('Thread', { id })}
            onReply={status => openComposer(navigation, auth, status)}
            onLink={onLink}
            onPhotos={(photos, selectedId) => navigation.push('Photos', { photos, selectedId })}
            posted={posted}
            accountId={account?.id}
            requireAccount={() => signIn(auth)}
            reauthenticate={() => signIn(auth)} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  accountError: { padding: 12, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center' },
});
