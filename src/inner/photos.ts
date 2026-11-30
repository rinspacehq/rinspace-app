import { secureUrl } from './api.ts';
import type { Attachment } from './api.ts';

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

export function postPhotos(attachments: Attachment[]) {
  const photos: PostPhoto[] = [];
  const ids = new Set<string>();
  for (const attachment of attachments) {
    if (attachment.type !== 'image' || ids.has(attachment.id)) continue;
    const uri = secureUrl(attachment.url);
    if (!uri) continue;
    const original = attachment.meta?.original;
    const aspect = original?.width && original.height ? original.width / original.height : original?.aspect;
    photos.push({
      id: attachment.id, uri, preview: secureUrl(attachment.preview_url),
      description: attachment.description?.trim() || undefined,
      aspect: typeof aspect === 'number' && Number.isFinite(aspect) && aspect > 0 ? aspect : undefined,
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
