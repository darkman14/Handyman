import * as ImagePicker from 'expo-image-picker';
import type { PickResult, PickSource } from './pickPhotos';
import { shrinkPhoto } from './shrinkPhoto';

export const canTakePhoto = true;

export async function pickPhotos(source: PickSource, limit: number): Promise<PickResult> {
  // The system prompt appears only here, after the person tapped "Add photos" / "Take photo".
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return { photos: [], denied: true };
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true, selectionLimit: limit });
  if (result.canceled) return { photos: [], denied: false };
  return { photos: await Promise.all(result.assets.map(shrinkPhoto)), denied: false };
}
