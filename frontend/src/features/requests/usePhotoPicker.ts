import { useState } from 'react';
import { pickPhotos, type PickSource, type PickedPhoto } from '@/lib/pickPhotos';

export const MAX_PHOTOS = 5;
export type PickNotice = 'limit' | 'denied' | 'invalid' | 'error' | null;

/** Picks photos for `room` free slots; extra picks are dropped (first ones kept) with a `limit` notice. */
export function usePhotoPicker(room: number) {
  const [notice, setNotice] = useState<PickNotice>(null);
  const [picking, setPicking] = useState(false);

  const pick = async (source: PickSource): Promise<PickedPhoto[]> => {
    setNotice(null);
    setPicking(true);
    try {
      const result = await pickPhotos(source, MAX_PHOTOS);
      if (result.denied) {
        setNotice('denied');
        return [];
      }
      if (result.photos.length > room) setNotice('limit');
      return result.photos.slice(0, Math.max(room, 0));
    } catch (e) {
      // expo-image-picker (web) rejects a file that is not an image or video before anything is uploaded.
      setNotice(/unsupported file type/i.test(e instanceof Error ? e.message : '') ? 'invalid' : 'error');
      return [];
    } finally {
      setPicking(false);
    }
  };
  return { pick, picking, notice, setNotice };
}
