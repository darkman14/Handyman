import * as ImagePicker from 'expo-image-picker';
import type { PickResult, PickSource } from './pickPhotos';
import { shrinkPhoto } from './shrinkPhoto';

export const canTakePhoto = false;

/** A browser file picker; there is no camera or permission step on the web. */
export async function pickPhotos(_source: PickSource, limit: number): Promise<PickResult> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: limit,
    quality: 1,
  });
  if (result.canceled) return { photos: [], denied: false };
  return { photos: await Promise.all(result.assets.map(shrinkPhoto)), denied: false };
}
