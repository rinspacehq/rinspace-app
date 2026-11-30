import Feather from '@expo/vector-icons/Feather';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Animated, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { fittedTransform, limitPhotoTransform, zoomPhotoAround } from './photos';
import type { PhotoTransform, PostPhoto } from './photos';
import { t } from './ui';

const white = '#f5f7fa';
const background = '#101418';

export function PhotoGallery({ photos, selectedId }: { photos: PostPhoto[]; selectedId: string }) {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const width = Math.max(1, window.width - insets.left - insets.right);
  const [height, setHeight] = useState(0);
  const [index, setIndex] = useState(() => Math.max(0, photos.findIndex(photo => photo.id === selectedId)));
  const [zoomLocked, setZoomLocked] = useState(false);
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const list = useRef<FlatList<PostPhoto>>(null);
  function page(next: number) {
    if (next < 0 || next >= photos.length) return;
    setIndex(next);
    setZoomLocked(false);
    list.current?.scrollToIndex({ index: next, animated: false });
  }

  const current = photos[index];
  if (!current) return <View style={styles.empty}><Text style={styles.text}>{t('没有可显示的图片', 'No images to display')}</Text></View>;

  return <GestureHandlerRootView style={styles.fill}>
    <SafeAreaView style={styles.fill} edges={['bottom', 'left', 'right']}>
      <StatusBar style="light" />
      <View style={styles.fill} onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}>
        {height > 0 && <FlatList ref={list} key={width} data={photos} keyExtractor={photo => photo.id} horizontal pagingEnabled
          testID="rinspace-photo-gallery" showsHorizontalScrollIndicator={false} scrollEnabled={!zoomLocked && photos.length > 1}
          initialScrollIndex={index} getItemLayout={(_rows, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={({ nativeEvent }) => {
            const selected = Math.max(0, Math.min(photos.length - 1, Math.round(nativeEvent.contentOffset.x / width)));
            if (selected !== index) {
              setZoomLocked(false);
              setIndex(selected);
            }
          }}
          initialNumToRender={1} maxToRenderPerBatch={2} windowSize={3}
          renderItem={({ item, index: pageIndex }) => <View style={{ width, height }}>
            {pageIndex === index ? <ZoomablePhoto key={`${item.id}:${width}`} photo={item} setPagingLocked={setZoomLocked} /> :
              item.preview ? <Image source={{ uri: item.preview }} resizeMode="contain" style={styles.fill} /> : null}
          </View>} />}
      </View>
      {(photos.length > 1 || current.description) && <View style={styles.footer}>
        {photos.length > 1 && <>
          <GalleryButton icon="chevron-left" label={t('上一张', 'Previous image')} disabled={index === 0} onPress={() => page(index - 1)} />
          <Text accessibilityLiveRegion="polite" testID="rinspace-photo-position" style={styles.text}>{index + 1} / {photos.length}</Text>
          <GalleryButton icon="chevron-right" label={t('下一张', 'Next image')} disabled={index === photos.length - 1} onPress={() => page(index + 1)} />
        </>}
        {current.description && <GalleryButton icon="align-left" label={t('查看图片描述', 'View image description')}
          testID="rinspace-photo-description" onPress={() => setDescriptionOpen(true)} />}
      </View>}
      <Modal visible={descriptionOpen} transparent animationType="fade" onRequestClose={() => setDescriptionOpen(false)}>
        <SafeAreaView style={styles.scrim} edges={['bottom', 'left', 'right']}>
          <Pressable accessibilityLabel={t('关闭图片描述', 'Close image description')} style={StyleSheet.absoluteFill} onPress={() => setDescriptionOpen(false)} />
          <View accessibilityViewIsModal style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text accessibilityRole="header" style={[styles.text, styles.sheetTitle]}>{t('图片描述', 'Image description')}</Text>
              <GalleryButton icon="x" label={t('关闭', 'Close')} onPress={() => setDescriptionOpen(false)} />
            </View>
            <ScrollView bounces={false}><Text selectable style={styles.description}>{current.description}</Text></ScrollView>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  </GestureHandlerRootView>;
}

function ZoomablePhoto({ photo, setPagingLocked }: { photo: PostPhoto; setPagingLocked: (locked: boolean) => void }) {
  const viewport = useRef({ width: 0, height: 0 });
  const aspect = useRef(photo.aspect);
  const current = useRef<PhotoTransform>(fittedTransform);
  const pinchOrigin = useRef({ transform: fittedTransform, x: 0, y: 0 });
  const panOrigin = useRef<PhotoTransform>(fittedTransform);
  const animation = useRef({ scale: new Animated.Value(1), x: new Animated.Value(0), y: new Animated.Value(0) }).current;
  const [magnified, setMagnified] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => () => setPagingLocked(false), [setPagingLocked]);

  function apply(value: PhotoTransform) {
    current.current = value;
    animation.x.setValue(value.x);
    animation.y.setValue(value.y);
    animation.scale.setValue(value.scale);
  }

  function finish(value: PhotoTransform) {
    apply(value.scale > 1.02 ? value : fittedTransform);
    const zoomed = current.current.scale > 1;
    setMagnified(zoomed);
    setPagingLocked(zoomed);
  }

  function toggle(point?: { x: number; y: number }) {
    const box = viewport.current;
    if (phase !== 'ready' || !box.width || !box.height) return;
    const center = point ?? { x: box.width / 2, y: box.height / 2 };
    const next = current.current.scale > 1 ? fittedTransform : zoomPhotoAround(fittedTransform, 2, center, center, box, aspect.current);
    finish(next);
  }

  const pinch = usePinchGesture({
    enabled: phase === 'ready', runOnJS: true,
    onActivate: ({ focalX, focalY }) => {
      pinchOrigin.current = { transform: current.current, x: focalX, y: focalY };
      setPagingLocked(true);
    },
    onUpdate: ({ scale, focalX, focalY }) => {
      const start = pinchOrigin.current;
      apply(zoomPhotoAround(start.transform, start.transform.scale * scale, start,
        { x: focalX, y: focalY }, viewport.current, aspect.current));
    },
    onDeactivate: () => finish(current.current),
  });
  const pan = usePanGesture({
    enabled: magnified, maxPointers: 1, minDistance: 2, runOnJS: true,
    onActivate: () => { panOrigin.current = current.current; },
    onUpdate: ({ translationX, translationY }) => {
      const start = panOrigin.current;
      apply(limitPhotoTransform({ scale: start.scale, x: start.x + translationX, y: start.y + translationY }, viewport.current, aspect.current));
    },
  });
  const doubleTap = useTapGesture({
    enabled: phase === 'ready', numberOfTaps: 2, maxDuration: 250, maxDelay: 300, maxDistance: 16, runOnJS: true,
    onActivate: ({ x, y }) => toggle({ x, y }),
  });
  const gestures = useSimultaneousGestures(pinch, pan, doubleTap);

  return <View style={styles.fill}>
    <GestureDetector gesture={gestures}>
      <View style={styles.viewport} collapsable={false}
        onLayout={({ nativeEvent }) => {
          viewport.current = nativeEvent.layout;
          if (current.current.scale > 1) finish(limitPhotoTransform(current.current, viewport.current, aspect.current));
        }}>
        {photo.preview && phase !== 'ready' && <Image source={{ uri: photo.preview }} resizeMode="contain" style={StyleSheet.absoluteFill} />}
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [
          { translateX: animation.x }, { translateY: animation.y }, { scale: animation.scale },
        ] }]}>
          <Image source={{ uri: photo.uri }} resizeMode="contain" key={attempt} style={StyleSheet.absoluteFill}
            accessible accessibilityLabel={photo.description || t('推文图片', 'Post image')}
            testID={`rinspace-view-photo-${photo.id}`}
            onLoad={({ nativeEvent }) => {
              const { width, height } = nativeEvent.source;
              if (width && height) aspect.current = width / height;
              setPhase('ready');
            }} onError={() => { finish(fittedTransform); setPhase('error'); }} />
        </Animated.View>
      </View>
    </GestureDetector>
    {phase === 'ready' && <View style={styles.zoom}>
      <GalleryButton icon={magnified ? 'zoom-out' : 'zoom-in'} label={magnified ? t('恢复原大小', 'Reset zoom') : t('放大图片', 'Zoom in')}
        testID={magnified ? 'rinspace-photo-reset-zoom' : 'rinspace-photo-zoom'} onPress={() => toggle()} />
    </View>}
    {phase === 'loading' && <View pointerEvents="none" style={styles.loading}><ActivityIndicator color={white} accessibilityLabel={t('正在加载图片', 'Loading image')} /></View>}
    {phase === 'error' && <View style={styles.loading}>
      <Text accessibilityLiveRegion="polite" style={styles.text}>{t('图片暂时无法加载', 'Couldn’t load image')}</Text>
      <Pressable accessibilityRole="button" onPress={() => { setPhase('loading'); setAttempt(value => value + 1); }} style={styles.retry}>
        <Text style={styles.text}>{t('重试', 'Retry')}</Text>
      </Pressable>
    </View>}
  </View>;
}

function GalleryButton({ icon, label, disabled, onPress, testID }: {
  icon: ComponentProps<typeof Feather>['name']; label: string; disabled?: boolean; onPress: () => void; testID?: string;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
    testID={testID} onPress={onPress}
    style={({ pressed }) => [styles.button, { opacity: disabled ? 0.35 : pressed ? 0.65 : 1 }]}>
    <Feather name={icon} size={21} color={white} />
  </Pressable>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: background },
  viewport: { flex: 1, overflow: 'hidden' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: background },
  text: { color: white, fontSize: 15, fontVariant: ['tabular-nums'] },
  footer: { minHeight: 52, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  zoom: { position: 'absolute', top: 10, end: 10, backgroundColor: '#1119', borderRadius: 24 },
  button: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  loading: { position: 'absolute', top: '50%', alignSelf: 'center', borderRadius: 12, backgroundColor: '#161b21',
    paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', gap: 6 },
  retry: { justifyContent: 'center', alignItems: 'center', minHeight: 44 },
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0008' },
  sheet: { maxHeight: '55%', width: '100%', maxWidth: 640, alignSelf: 'center', backgroundColor: '#202730',
    borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 18, fontWeight: '700' },
  description: { color: white, fontSize: 16, lineHeight: 24 },
});
