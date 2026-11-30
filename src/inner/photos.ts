import { secureUrl } from './api.ts';
import type { Attachment, AttachmentDimensions } from './api.ts';

export interface PostPhoto {
  id: string;
  uri: string;
  preview?: string;
  description?: string;
  aspect?: number;
}

export type OpenPhotos = (photos: PostPhoto[], selectedId: string) => void;
type Size = { width: number; height: number };
type Point = { x: number; y: number };
export type PhotoTransform = Point & { scale: number };

export const fittedTransform: PhotoTransform = { x: 0, y: 0, scale: 1 };
export const mediaGap = 4;

export function imageAspect(dimensions?: AttachmentDimensions) {
  const { width, height, aspect } = dimensions ?? {};
  const ratio = width && height && width > 0 && height > 0 ? width / height : aspect;
  return typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0 ? ratio : undefined;
}

export function mediaRows(aspects: number[], width: number): Size[][] {
  const rows: Size[][] = [];
  for (let start = 0; start < aspects.length;) {
    const remaining = aspects.length - start;
    let count = remaining === 3 ? 3 : Math.min(2, remaining);
    for (; count > 0; count--) {
      const ratios = aspects.slice(start, start + count);
      const rowWidth = width - (count - 1) * mediaGap;
      const height = Math.min(324, rowWidth / ratios.reduce((sum, ratio) => sum + ratio, 0));
      const row = ratios.map(ratio => ({ width: height * ratio, height }));
      if (count === 1 || (height >= 76 && row.every(tile => tile.width >= 52))) {
        rows.push(row);
        break;
      }
    }
    start += count;
  }
  return rows;
}

export function postPhotos(attachments: Attachment[]) {
  const photos: PostPhoto[] = [];
  const ids = new Set<string>();
  for (const attachment of attachments) {
    if (attachment.type !== 'image' || ids.has(attachment.id)) continue;
    const uri = secureUrl(attachment.url);
    if (!uri) continue;
    photos.push({
      id: attachment.id, uri, preview: secureUrl(attachment.preview_url),
      description: attachment.description?.trim() || undefined,
      aspect: imageAspect(attachment.meta?.original) ?? imageAspect(attachment.meta?.small),
    });
    ids.add(attachment.id);
  }
  return photos;
}

export function limitPhotoTransform(value: PhotoTransform, viewport: Size, aspect?: number) {
  const scale = Math.max(1, Math.min(4, value.scale));
  if (scale === 1 || !viewport.width || !viewport.height) return fittedTransform;
  const imageAspect = aspect || viewport.width / viewport.height || 1;
  const width = Math.min(viewport.width, viewport.height * imageAspect);
  const height = width / imageAspect;
  const limitX = Math.max(0, (width * scale - viewport.width) / 2);
  const limitY = Math.max(0, (height * scale - viewport.height) / 2);
  return {
    scale,
    x: limitX ? Math.max(-limitX, Math.min(limitX, value.x)) : 0,
    y: limitY ? Math.max(-limitY, Math.min(limitY, value.y)) : 0,
  };
}

export function zoomPhotoAround(base: PhotoTransform, scale: number, from: Point, to: Point, viewport: Size, aspect?: number) {
  const target = Math.max(1, Math.min(4, scale));
  const ratio = target / base.scale;
  return limitPhotoTransform({
    scale: target,
    x: to.x - viewport.width / 2 - (from.x - viewport.width / 2 - base.x) * ratio,
    y: to.y - viewport.height / 2 - (from.y - viewport.height / 2 - base.y) * ratio,
  }, viewport, aspect);
}
