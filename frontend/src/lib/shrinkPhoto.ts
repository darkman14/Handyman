import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';
import type { PickedPhoto } from './pickPhotos';

export const MAX_SIDE = 2000;

export type Asset = { uri: string; width?: number; height?: number; fileSize?: number; mimeType?: string | null };

/** Types the API accepts (workflow: JPEG, PNG, WebP, HEIC). Anything else is left alone so the API refuses it. */
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

const sizeOf = async (uri: string): Promise<number> => (await (await fetch(uri)).blob()).size;

/**
 * Shrinks a picked image to at most 2000 px on its long side and re-encodes it as JPEG (workflow: photos are
 * kept small). When the image can't be decoded here (for example HEIC in a browser) the original is kept;
 * the API still checks type and size.
 */
export async function shrinkPhoto(asset: Asset): Promise<PickedPhoto> {
  const declared = (asset.mimeType ?? '').toLowerCase();
  if (declared && !IMAGE_TYPES.includes(declared)) {
    // A browser can draw an SVG or similar and would turn it into a JPEG; a file of another type is not a photo.
    return { uri: asset.uri, contentType: declared, sizeBytes: asset.fileSize ?? (await sizeOf(asset.uri)) };
  }
  try {
    const { width = 0, height = 0 } = asset;
    const actions = Math.max(width, height) > MAX_SIDE ? [{ resize: width >= height ? { width: MAX_SIDE } : { height: MAX_SIDE } }] : [];
    const out = await manipulateAsync(asset.uri, actions, { compress: 0.8, format: SaveFormat.JPEG });
    return { uri: out.uri, contentType: 'image/jpeg', sizeBytes: await sizeOf(out.uri) };
  } catch {
    return { uri: asset.uri, contentType: asset.mimeType || 'image/jpeg', sizeBytes: asset.fileSize ?? (await sizeOf(asset.uri)) };
  }
}
