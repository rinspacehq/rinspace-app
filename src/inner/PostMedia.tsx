import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { secureUrl } from './api';
import type { Attachment } from './api';
import { imageAspect, mediaGap, mediaRows, postPhotos } from './photos';
import type { OpenPhotos } from './photos';
import { t, usePalette } from './ui';

export function PostMedia({ attachments, onPhotos, onLink }: {
  attachments: Attachment[];
  onPhotos: OpenPhotos;
  onLink: (url: string) => void;
}) {
  const palette = usePalette();
  const [width, setWidth] = useState(0);
  const [loadedAspects, setLoadedAspects] = useState<Record<string, number>>({});
  const photos = postPhotos(attachments);
  const items = attachments.flatMap((attachment, index) => {
    const original = secureUrl(attachment.url);
    if (!original) return [];
    const preview = secureUrl(attachment.preview_url);
    const aspect = (preview ? imageAspect(attachment.meta?.small) : undefined) ?? imageAspect(attachment.meta?.original);
    return [{ attachment, index, original, preview, aspect, isPhoto: attachment.type === 'image' }];
  });
  if (!items.length) return null;

  const rows = width > 0 ? mediaRows(items.map(item => item.aspect ?? loadedAspects[item.attachment.id] ?? 16 / 9), width) : [];
  let start = 0;
  return (
    <View style={styles.media} onLayout={event => setWidth(Math.min(event.nativeEvent.layout.width, 400))}>
      {rows.map(row => {
        const rowItems = items.slice(start, start + row.length);
        start += row.length;
        return <View key={rowItems[0].attachment.id} style={styles.row}>
          {rowItems.map(({ attachment, index, original, preview, aspect, isPhoto }, column) => {
            const label = isPhoto ? t(`打开第 ${index + 1} 张图片`, `Open image ${index + 1}`) : t('打开媒体', 'Open media');
            return <Pressable key={attachment.id} accessibilityRole="button"
              accessibilityLabel={attachment.description ? `${label} · ${attachment.description}` : label}
              testID={isPhoto ? `rinspace-open-photo-${attachment.id}` : undefined}
              onPress={() => isPhoto ? onPhotos(photos, attachment.id) : onLink(original)}
              style={[styles.tile, row[column], !isPhoto && { backgroundColor: palette.background }]}>
              <Image resizeMode={isPhoto ? 'contain' : 'cover'} source={{ uri: preview ?? original }} style={StyleSheet.absoluteFill}
                onLoad={!aspect ? ({ nativeEvent: { source } }) => {
                  const ratio = imageAspect(source);
                  if (ratio) setLoadedAspects(previous => previous[attachment.id] === ratio ? previous : { ...previous, [attachment.id]: ratio });
                } : undefined} />
              {!isPhoto && <Feather name="play-circle" size={30} color="#fff" />}
            </Pressable>;
          })}
        </View>;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  media: { gap: mediaGap, marginTop: 8 },
  row: { flexDirection: 'row', gap: mediaGap },
  tile: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, overflow: 'hidden' },
});
