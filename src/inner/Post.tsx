import Feather from '@expo/vector-icons/Feather';
import { parseDocument } from 'htmlparser2';
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { secureUrl, statusContent } from './api';
import type { Status } from './api';
import { t, usePalette } from './ui';

const timestamp = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

type HtmlNode = ReturnType<typeof parseDocument>['children'][number];

function renderNode(node: HtmlNode, key: string, onLink: (url: string) => void, accent: string): ReactNode {
  if (node.type === 'text') return node.data;
  if (node.type !== 'tag') return null;
  if (node.name === 'br') return '\n';
  if ((node.attribs.class ?? '').split(' ').includes('invisible')) return null;
  const children = node.children.map((child, index) => renderNode(child, `${key}.${index}`, onLink, accent));
  if (node.name === 'a') {
    const url = secureUrl(node.attribs.href);
    if (url) return <Text key={key} accessibilityRole="link" style={{ color: accent }} onPress={() => onLink(url)}>{children}</Text>;
  }
  if (node.name === 'strong' || node.name === 'b') return <Text key={key} style={{ fontWeight: '700' }}>{children}</Text>;
  if (node.name === 'em' || node.name === 'i') return <Text key={key} style={{ fontStyle: 'italic' }}>{children}</Text>;
  if (node.name === 'img') return node.attribs.alt ?? '';
  return <Text key={key}>{children}{node.name === 'p' || node.name === 'li' || node.name === 'blockquote' ? '\n' : ''}</Text>;
}

export function Post({ item, onOpen, onReply, onLink, onPhoto, detail }: {
  item: Status;
  onOpen?: (id: string) => void;
  onReply: (status: Status) => void;
  onLink: (url: string) => void;
  onPhoto: (url: string, description?: string) => void;
  detail?: boolean;
}) {
  const palette = usePalette();
  const status = statusContent(item);
  const [revealed, setRevealed] = useState(false);
  const [showMedia, setShowMedia] = useState(false);
  const html = useMemo(() => parseDocument(status.content).children, [status.content]);
  const avatar = secureUrl(status.account.avatar_static);
  const collapsed = status.spoiler_text && !revealed;
  const quote = status.quote?.quoted_status;
  const date = timestamp.format(new Date(status.created_at));
  const permalink = secureUrl(status.url);

  return (
    <View style={[styles.post, { backgroundColor: palette.surface, borderBottomColor: palette.line }]}>
      {item.reblog && <Text style={{ color: palette.secondary, fontSize: 13, marginBottom: 6 }}>
        <Feather name="repeat" size={14} /> {t(`${item.account.display_name || item.account.acct} 转发了`, `${item.account.display_name || item.account.acct} boosted`)}
      </Text>}
      <View style={styles.row}>
        {avatar ? <Image source={{ uri: avatar }} style={styles.avatar} /> : <View style={[styles.avatar, { backgroundColor: palette.line }]} />}
        <View style={styles.body}>
          <Pressable accessibilityRole={onOpen ? 'button' : undefined} onPress={onOpen ? () => onOpen(status.id) : undefined}
            testID={onOpen ? `rinspace-open-status-${status.id}` : detail ? `rinspace-current-status-${status.id}` : undefined}
            style={styles.author}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={[styles.name, { color: palette.text }]}>{status.account.display_name || status.account.acct}</Text>
              <Text numberOfLines={1} style={{ color: palette.secondary }}>@{status.account.acct}</Text>
            </View>
            <Text style={{ color: palette.secondary, fontSize: 12 }}>{date}</Text>
          </Pressable>
          {status.spoiler_text ? (
            <Pressable onPress={() => setRevealed(!revealed)} accessibilityRole="button" style={styles.textAction}>
              <Text style={{ color: palette.text }}>{status.spoiler_text}</Text>
              <Text style={{ color: palette.accent, fontWeight: '600' }}>{revealed ? t('收起', 'Hide') : t('查看内容', 'Show content')}</Text>
            </Pressable>
          ) : null}
          {!collapsed && <>
            {html.length > 0 && <Text selectable={detail} onPress={onOpen ? () => onOpen(status.id) : undefined}
              style={[styles.content, { color: palette.text }]} numberOfLines={detail ? undefined : 12}>
              {html.map((node, index) => renderNode(node, String(index), onLink, palette.accent))}
            </Text>}
            {status.poll?.options.map((option, index) => <Text key={index}
              style={[styles.quote, { color: palette.text, borderColor: palette.line }]}>{option.title}</Text>)}
            {quote && onOpen && <Pressable accessibilityRole="button" onPress={() => onOpen(quote.id)}
              style={[styles.quote, { borderColor: palette.line }]}>
              <Text style={{ color: palette.accent }}>{t('查看引用推文', 'View quoted post')} · @{quote.account.acct}</Text>
            </Pressable>}
            {status.sensitive && status.media_attachments.length > 0 && !showMedia ? (
              <Pressable accessibilityRole="button" onPress={() => setShowMedia(true)} style={styles.textAction}>
                <Text style={{ color: palette.accent }}>{t('显示敏感媒体', 'Show sensitive media')}</Text>
              </Pressable>
            ) : (
              <View style={status.media_attachments.length ? styles.media : undefined}>
                {status.media_attachments.map(media => {
                  const thumb = secureUrl(media.preview_url ?? media.url);
                  const original = secureUrl(media.url);
                  if (!original) return null;
                  return (
                    <Pressable key={media.id} accessibilityRole="button"
                      accessibilityLabel={media.description || t('打开媒体', 'Open media')}
                      onPress={() => media.type === 'image' ? onPhoto(original, media.description ?? undefined) : onLink(original)}
                      style={[styles.mediaTile, { backgroundColor: palette.background }]}>
                      {thumb ? <Image resizeMode="cover" source={{ uri: thumb }} style={StyleSheet.absoluteFill} /> : null}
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
            <Text accessibilityLabel={t(`${status.reblogs_count} 次转发`, `${status.reblogs_count} boosts`)} style={{ color: palette.secondary }}>
              <Feather name="repeat" size={16} /> {status.reblogs_count || ''}
            </Text>
            <Text accessibilityLabel={t(`${status.favourites_count} 次喜欢`, `${status.favourites_count} favourites`)} style={{ color: palette.secondary }}>
              <Feather name="heart" size={16} /> {status.favourites_count || ''}
            </Text>
            {permalink && <Pressable accessibilityRole="link" accessibilityLabel={t('在网页查看', 'Open on the web')}
              style={styles.metric} onPress={() => onLink(permalink)}>
              <Feather name="external-link" size={16} color={palette.secondary} />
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
  name: { fontSize: 15, fontWeight: '700' },
  content: { marginTop: 7, fontSize: 16, lineHeight: 24 },
  textAction: { minHeight: 42, justifyContent: 'center', gap: 5 },
  media: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 7 },
  mediaTile: { flexGrow: 1, flexBasis: '47%', height: 146, alignItems: 'center', justifyContent: 'center', borderRadius: 10, overflow: 'hidden' },
  quote: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 10, marginVertical: 3 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  metric: { minHeight: 44, minWidth: 36, flexDirection: 'row', gap: 5, alignItems: 'center' },
});
