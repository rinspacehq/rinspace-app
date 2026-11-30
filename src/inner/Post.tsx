import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { Alert, Image, Share, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';

import { secureUrl, statusContent } from './api';
import type { Status } from './api';
import { postPhotos } from './photos';
import type { OpenPhotos } from './photos';
import { t, usePalette } from './ui';
import { siteOrigin } from '../navigation';
import { PollCard } from './PollCard';
import { PostText } from './PostText';
import { useReactions } from './useReactions';

const timestamp = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export function Post({ item, onOpen, onReply, onLink, onPhotos, detail, token, accountId, requireAccount }: {
  item: Status;
  onOpen?: (id: string) => void;
  onReply: (status: Status) => void;
  onLink: (url: string) => void;
  onPhotos: OpenPhotos;
  detail?: boolean;
  token?: string;
  accountId?: string;
  requireAccount?: () => void;
}) {
  const palette = usePalette();
  const status = statusContent(item);
  const { reaction, busy, toggle } = useReactions(status, accountId, token);
  const liked = reaction.favourited === true;
  const favouriteColor = liked ? (palette.dark ? '#ffb900' : '#bb4d00') : palette.secondary;
  const [revealed, setRevealed] = useState(false);
  const [showMedia, setShowMedia] = useState(false);
  const profileUrl = `${siteOrigin}/@${encodeURIComponent(status.account.acct)}?world=inner`;
  const avatar = secureUrl(status.account.avatar_static);
  const collapsed = status.spoiler_text && !revealed;
  const openPost = onOpen && !detail ? () => onOpen(status.id) : undefined;
  const quote = status.quote?.quoted_status;
  const quotedContent = quote?.spoiler_text || (!quote?.sensitive ? quote?.content : undefined);
  const date = timestamp.format(new Date(status.created_at));
  const photos = status.sensitive && !showMedia ? [] : postPhotos(status.media_attachments);
  const shareUrl = status.visibility === 'public' || status.visibility === 'unlisted' ? `${siteOrigin}/p/${status.id}` : undefined;
  function react(action: 'favourite' | 'reblog' | 'bookmark') {
    if (!token) {
      requireAccount?.();
      return;
    }
    void toggle(action).catch(() => Alert.alert(t('暂时无法更新推文，请重试', 'Couldn’t update this post. Try again.')));
  }

  return (
    <View style={[styles.post, { backgroundColor: palette.surface, borderBottomColor: palette.line }]}>
      {item.reblog && <Text style={{ color: palette.secondary, fontSize: 13, marginBottom: 6 }}>
        <Feather name="repeat" size={14} /> {t(`${item.account.display_name || item.account.acct} 转发了`, `${item.account.display_name || item.account.acct} boosted`)}
      </Text>}
      <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('查看作者主页', 'View author profile')} hitSlop={4}
          onPress={() => onLink(profileUrl)}>
          {avatar ? <Image source={{ uri: avatar }} style={styles.avatar} /> : <View style={[styles.avatar, { backgroundColor: palette.line }]} />}
        </Pressable>
        <View style={styles.body}>
          <View style={styles.author}>
            <Pressable accessibilityRole="button" onPress={() => onLink(profileUrl)} style={styles.accountName}>
              <Text numberOfLines={1} style={[styles.name, { color: palette.text }]}>{status.account.display_name || status.account.acct}</Text>
              <Text numberOfLines={1} style={{ color: palette.secondary }}>@{status.account.acct}</Text>
            </Pressable>
            <Pressable accessibilityRole={openPost ? 'button' : undefined} onPress={openPost}
              accessibilityLabel={openPost ? t('打开会话', 'Open conversation') : undefined}
              testID={detail ? `rinspace-current-status-${status.id}` : openPost ? `rinspace-open-status-${status.id}` : undefined}
              style={styles.timestamp}>
              <Text style={{ color: palette.secondary, fontSize: 12 }}>{date}</Text>
            </Pressable>
          </View>
          {status.spoiler_text ? (
            <Pressable onPress={() => setRevealed(!revealed)} accessibilityRole="button" style={styles.textAction}>
              <Text style={{ color: palette.text }}>{status.spoiler_text}</Text>
              <Text style={{ color: palette.accent, fontWeight: '600' }}>{revealed ? t('收起', 'Hide') : t('查看内容', 'Show content')}</Text>
            </Pressable>
          ) : null}
          {!collapsed && <>
            {status.content ? <PostText html={status.content} onLink={onLink} selectable={detail}
              onPress={openPost} style={styles.content}
              numberOfLines={detail ? undefined : 12} /> : null}
            {Boolean(status.poll?.options.length) && status.poll && <PollCard key={`${accountId ?? 'guest'}:${status.poll.id}`} initial={status.poll}
              token={token} accountId={accountId} requireAccount={requireAccount} />}
            {status.quote && onOpen ? quote ? <Pressable accessibilityRole="button"
              accessibilityLabel={t('打开引用推文', 'Open quoted post')} testID={`rinspace-quoted-post-${quote.id}`}
              onPress={() => onOpen(quote.id)} style={[styles.quote, { borderColor: palette.line }]}>
              <Text style={{ color: palette.accent, fontWeight: '600' }} numberOfLines={1}>@{quote.account.acct}</Text>
              {quotedContent ? quote.spoiler_text ? <Text style={{ color: palette.text }} numberOfLines={2}>{quotedContent}</Text>
                : <PostText html={quotedContent} onLink={onLink} numberOfLines={3} /> :
                <Text style={{ color: palette.secondary }}>{t('查看引用推文', 'View quoted post')}</Text>}
            </Pressable> : <View style={[styles.quote, { borderColor: palette.line }]}>
              <Text style={{ color: palette.secondary }}>{t('引用推文不可用', 'Quoted post unavailable')}</Text>
            </View> : null}
            {status.sensitive && status.media_attachments.length > 0 && !showMedia ? (
              <Pressable accessibilityRole="button" onPress={() => setShowMedia(true)} style={styles.textAction}>
                <Text style={{ color: palette.accent }}>{t('显示敏感媒体', 'Show sensitive media')}</Text>
              </Pressable>
            ) : (
              <View style={status.media_attachments.length ? styles.media : undefined}>
                {status.media_attachments.map((media, index) => {
                  const thumb = secureUrl(media.preview_url) ?? secureUrl(media.url);
                  const original = secureUrl(media.url);
                  if (!original) return null;
                  const isPhoto = media.type === 'image';
                  const singlePhoto = status.media_attachments.length === 1 && photos[0];
                  const label = isPhoto ? t(`打开第 ${index + 1} 张图片`, `Open image ${index + 1}`) : t('打开媒体', 'Open media');
                  return (
                    <Pressable key={media.id} accessibilityRole="button"
                      accessibilityLabel={media.description ? `${label} · ${media.description}` : label}
                      testID={isPhoto ? `rinspace-open-photo-${media.id}` : undefined}
                      onPress={() => isPhoto ? onPhotos(photos, media.id) : onLink(original)}
                      style={[styles.mediaTile, { backgroundColor: palette.background }, singlePhoto && {
                        height: undefined, maxHeight: 324, flexBasis: '100%', aspectRatio: singlePhoto.aspect ?? 1.7,
                      }]}>
                      {thumb ? <Image resizeMode={isPhoto ? 'contain' : 'cover'} source={{ uri: thumb }} style={StyleSheet.absoluteFill} /> : null}
                      {media.type !== 'image' && <Feather name="play-circle" size={30} color="#fff" />}
                    </Pressable>
                  );
                })}
              </View>
            )}
          </>}
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('回复', 'Reply')} onPress={() => onReply(status)} style={styles.metric}>
              <Feather name="message-circle" size={17} color={palette.accent} />
              <Text style={{ color: palette.secondary }}>{status.replies_count || ''}</Text>
            </Pressable>
            {shareUrl && <Pressable accessibilityRole="button" accessibilityLabel={t('转发', 'Boost')}
              accessibilityState={{ selected: reaction.reblogged === true, disabled: busy }} disabled={busy}
              style={styles.metric} onPress={() => react('reblog')}>
              <Feather name="repeat" size={17} color={reaction.reblogged ? palette.accent : palette.secondary} />
              <Text style={{ color: palette.secondary }}>{reaction.reblogs_count || ''}</Text>
            </Pressable>}
            <Pressable accessibilityRole="button" accessibilityLabel={liked ? t('取消喜欢', 'Unfavourite') : t('喜欢', 'Favourite')}
              accessibilityState={{ selected: liked, disabled: busy }} disabled={busy}
              testID={`rinspace-favourite-${status.id}`}
              style={({ pressed }) => [styles.metric, { opacity: pressed ? 0.6 : 1 }]} onPress={() => react('favourite')}>
              <Svg width={18} height={18} viewBox="0 0 24 24">
                <Polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"
                  fill={liked ? favouriteColor : 'none'} stroke={favouriteColor} strokeWidth={2} strokeLinejoin="round" />
              </Svg>
              <Text style={{ color: favouriteColor }}>{reaction.favourites_count || ''}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('收藏', 'Bookmark')}
              accessibilityState={{ selected: reaction.bookmarked === true, disabled: busy }} disabled={busy}
              style={styles.metric} onPress={() => react('bookmark')}>
              <Feather name="bookmark" size={17} color={reaction.bookmarked ? palette.accent : palette.secondary} />
            </Pressable>
            {shareUrl && <Pressable accessibilityRole="button" accessibilityLabel={t('分享', 'Share')}
              style={styles.metric} onPress={() => { void Share.share({ message: shareUrl }).catch(() => undefined); }}
              >
              <Feather name="share" size={16} color={palette.secondary} />
            </Pressable>}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  post: { paddingHorizontal: 14, paddingTop: 13, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  body: { flex: 1, minWidth: 0 },
  author: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  accountName: { flex: 1, minWidth: 0 },
  timestamp: { minWidth: 44, minHeight: 44, alignItems: 'flex-end' },
  name: { fontSize: 15, fontWeight: '700' },
  content: { marginTop: 7, fontSize: 16, lineHeight: 24 },
  textAction: { minHeight: 42, justifyContent: 'center', gap: 5 },
  media: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 7 },
  mediaTile: { flexGrow: 1, flexBasis: '47%', height: 146, alignItems: 'center', justifyContent: 'center', borderRadius: 10, overflow: 'hidden' },
  quote: { gap: 5, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 10, marginVertical: 3 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  metric: { minHeight: 44, minWidth: 36, flexDirection: 'row', gap: 5, alignItems: 'center' },
});
