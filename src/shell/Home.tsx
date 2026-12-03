import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useState } from 'react';
import { Keyboard, View } from 'react-native';

import { AccountDrawer } from '../AccountDrawer';
import type { DrawerAction } from '../AccountDrawer';
import { secureUrl } from '../inner/api';
import type { Status } from '../inner/api';
import type { InnerSession } from '../inner/auth';
import { Notifications, useInboxCount } from '../inner/Notifications';
import { InnerScreen, signIn } from '../inner/Screen';
import type { StackNav } from '../inner/Screen';
import { InnerSearch } from '../inner/Search';
import { Action, Feedback, isChinese, t, usePalette } from '../inner/ui';
import { siteOrigin } from '../navigation';
import type { useOuterSession } from '../outer/auth';
import { Browse, BrowseEntrypoints } from '../outer/Browse';
import { outerProfileAvatar } from '../outer/api';
import type { OuterAccountProfile } from '../outer/api';
import { OuterHome } from '../outer/Home';
import { OuterNotifications } from '../outer/Notifications';
import { QRLoginScanner } from '../outer/QRLoginScanner';
import type { AndroidUpdate } from '../updates/releases';
import { useUpdatePrompt } from '../updates/useUpdatePrompt';
import { AccountTrigger, FeedPicker, PageHeader, Pane, RootFrame } from './layout';
import { isHome } from './navigation';
import type { OuterSection, RootTab, World } from './navigation';

const outerSections: { key: OuterSection; text: string }[] = [
  { key: 'community', text: t('社区流', 'Community') },
  { key: 'tags', text: t('标签', 'Tags') },
  { key: 'books', text: t('书库', 'Library') },
];

export function NativeHome({ world, tab, select, section, selectSection, navigation, auth, outer, outerProfile, link, signInOuter, update, posted, publish }: {
  world: World;
  tab: RootTab;
  select: (tab: RootTab) => void;
  section: OuterSection;
  selectSection: (section: OuterSection) => void;
  navigation: StackNav;
  auth: InnerSession;
  outer: ReturnType<typeof useOuterSession>;
  outerProfile?: OuterAccountProfile;
  link: (url: string) => void;
  signInOuter: () => void;
  update?: AndroidUpdate;
  posted?: Status;
  publish: () => void;
}) {
  const palette = usePalette();
  const focused = useIsFocused();
  const [drawer, setDrawer] = useState(false);
  const [scanning, setScanning] = useState(false);
  const inner = world === 'inner';
  const account = auth.session?.account;
  const inbox = useInboxCount(inner ? auth.session?.token : undefined, focused);
  useEffect(() => {
    if (inner && tab === 'notifications') inbox.refresh();
  }, [inbox.refresh, inner, tab]);
  const avatar = inner ? secureUrl(account?.avatar_static) : outerProfileAvatar(outerProfile);
  const outerName = outerProfile?.display_name || outer.user?.displayName;
  const openDrawer = useCallback(() => { Keyboard.dismiss(); setDrawer(true); }, []);
  const leading = <AccountTrigger avatar={avatar} name={inner ? undefined : outerName} outer={!inner} open={openDrawer} />;

  useEffect(() => { if (!focused) setDrawer(false); }, [focused]);

  function finish(action: DrawerAction) {
    setDrawer(false);
    switch (action.type) {
      case 'sign-in':
        if (inner) signIn(auth);
        else signInOuter();
        break;
      case 'sign-out':
        if (inner) void auth.signOut();
        else void outer.signOut();
        break;
      case 'app-info':
        navigation.push('AppInfo');
        break;
      case 'recent':
        navigation.push('RecentArticles');
        break;
      case 'scan':
        void outer.signIn().then(authorized => { if (authorized) setScanning(true); });
        break;
      case 'profile':
        if (inner && account) navigation.push('Profile', { acct: account.acct });
        else if (!inner) navigation.push('OuterProfile');
        break;
      case 'bookmarks':
        navigation.push('Bookmarks');
        break;
      case 'outer-bookmarks':
        navigation.push('OuterBookmarks');
        break;
      case 'creator':
        navigation.push('CreatorCenter');
        break;
      case 'wallet':
        navigation.push('Wallet');
        break;
      case 'sponsor':
        navigation.push('Sponsor');
        break;
      case 'settings':
        navigation.push('AppSettings', { world });
        break;
      case 'navigate':
        if (action.path === '/explore?world=inner') navigation.push('Web', { url: action.path });
        else link(new URL(action.path, siteOrigin).href);
        break;
    }
  }

  const disclosure = { language: isChinese ? 'zh' as const : 'en' as const, dark: palette.dark };
  const identity = inner && account
    ? { ...disclosure, name: account.display_name || account.acct, handle: account.username, avatar,
      profilePath: `/@${encodeURIComponent(account.username)}?world=inner` }
    : !inner && outer.user ? { ...disclosure, name: outerName || t('个人账户', 'Your account'),
      handle: outerProfile?.username, avatar, profilePath: '/me' }
    : disclosure;
  const showing = (worldTab: RootTab, inInner = inner) => tab === worldTab && inInner === inner;
  const openArticle = (id: string) => navigation.push('Article', { id });
  const openTag = (tagId: string, title: string) => navigation.push('Browse', { kind: 'tag', tagId, title });
  const sectionPicker = <FeedPicker value={section} options={outerSections} select={selectSection}
    align="left" testID="rinspace-outer-section-picker" />;
  const communityVisible = showing('home', false) && section === 'community';
  const atHome = isHome(world, tab, section);
  const homeHint = atHome
    ? inner ? t('切换到表世界', 'Switch to the outer world') : t('切换到里世界', 'Switch to the inner world')
    : undefined;
  useUpdatePrompt(update, focused && !drawer && !scanning && atHome);

  return <>
    <RootFrame tab={tab} drawerOpen={drawer} openDrawer={openDrawer} select={select} homeHint={homeHint}
      publish={publish} publishBusy={inner && Boolean(auth.busy)} notificationCount={inbox.count}>
      <Pane active={showing('home', true)}>
        <InnerScreen navigation={navigation} auth={auth} posted={posted} accountAction={leading} onLink={link}
          visible={focused && showing('home', true)} />
      </Pane>
      <Pane active={communityVisible}>
        <OuterHome token={outer.token} leading={sectionPicker} account={leading} signIn={signInOuter} loginBusy={outer.busy} loginError={outer.error}
          open={item => openArticle(item.id)} openTag={openTag} visible={focused && communityVisible} />
      </Pane>
      {section !== 'community' && <Pane active={showing('home', false)}>
        <PageHeader leading={sectionPicker}>{leading}</PageHeader>
        <Browse key={section} kind={section} open={openArticle} openTag={openTag} />
      </Pane>}
      <Pane active={showing('search', true)}>
        <InnerSearch auth={auth} navigation={navigation} accountAction={leading} active={focused && showing('search', true)} onLink={link} />
      </Pane>
      <Pane active={showing('search', false)}>
        <Browse kind="search" leading={leading} open={openArticle} openTag={openTag}
          discovery={<BrowseEntrypoints open={kind => kind === 'graph' ? navigation.push('Graph') : navigation.push('Browse', { kind })} />} />
      </Pane>
      <Pane active={showing('notifications')}>
        <PageHeader leading={inner ? undefined : leading} title={t('通知', 'Notifications')}>{inner && leading}</PageHeader>
        {inner ? auth.session ? <Notifications key={auth.session.account.id} token={auth.session.token} accountId={auth.session.account.id}
          active={showing('notifications')} open={id => navigation.push('Thread', { id })}
          profile={acct => navigation.push('Profile', { acct })} authenticate={() => signIn(auth)} updateCount={inbox.refresh} /> :
          <View style={{ gap: 6, alignItems: 'center' }}>
            <Feedback message={t('登录后查看里世界通知', 'Sign in to see inner-world notifications')} />
            <Action label={t('登录', 'Sign in')} onPress={() => signIn(auth)} disabled={Boolean(auth.busy)} />
          </View> :
          <OuterNotifications key={outer.user?.id ?? 'guest'} token={outer.token} active={showing('notifications')} open={link}
            signIn={signInOuter} onWeb={() => navigation.push('Web', { url: '/notifications' })} />}
      </Pane>
    </RootFrame>
    {drawer && <AccountDrawer side="left" account={identity} onAction={finish}
      app={{ world, update: update?.version }} />}
    {scanning && <QRLoginScanner onClose={() => setScanning(false)} getToken={outer.getToken} getSessionId={outer.getSessionId} />}
  </>;
}
