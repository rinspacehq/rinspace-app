import { useCallback, useEffect, useState } from 'react';
import { Action, Feedback, t } from '../inner/ui';
import { AccountPage, AccountRow } from '../shell/AccountSettings';
import { outerCollectionFolder } from './api';
import type { CollectionFolder, PublicEntry } from './api';

type FolderContents = Awaited<ReturnType<typeof outerCollectionFolder>>;

export function OuterBookmarks({ token, folderId, signIn, openFolder, open }: {
  token?: string;
  folderId?: string;
  signIn: () => void;
  openFolder: (folder: CollectionFolder) => void;
  open: (entry: PublicEntry) => void;
}) {
  const [data, setData] = useState<FolderContents>();
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => setRefresh(value => value + 1), []);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setState('loading');
    void outerCollectionFolder(token, controller.signal, folderId).then(result => {
      if (controller.signal.aborted) return;
      setData(result);
      setState('ready');
    }).catch(() => { if (!controller.signal.aborted) setState('failed'); });
    return () => controller.abort();
  }, [folderId, refresh, token]);

  return <AccountPage testID="rinspace-outer-bookmarks" refresh={token ? reload : undefined} loading={!!data && state === 'loading'}>
    {!token ? <>
      <Feedback message={t('登录后查看收藏', 'Sign in to see your bookmarks')} />
      <Action label={t('登录', 'Sign in')} onPress={signIn} />
    </> : <>
      {data?.children?.map(folder => <AccountRow key={folder.id} label={folder.name} icon="folder"
        onPress={() => openFolder(folder)} />)}
      {data?.items?.map(({ collectionId, item }) => <AccountRow key={collectionId} label={item.book?.bookTitle || item.title}
        detail={item.author} icon={item.type === 'book' ? 'book-open' : 'file-text'} onPress={() => open(item)} />)}
      {state === 'ready' && !data?.children?.length && !data?.items?.length && <Feedback message={t('这里还没有收藏', 'No bookmarks here yet')} />}
      {state === 'loading' && !data && <Feedback loading />}
      {state === 'failed' && <Feedback message={t('暂时无法读取收藏', 'Couldn’t load bookmarks')} retry={reload} />}
    </>}
  </AccountPage>;
}
