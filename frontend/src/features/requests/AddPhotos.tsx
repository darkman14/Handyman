import { useEffect } from 'react';
import { View } from 'react-native';
import { en } from '@/i18n/en';
import { canTakePhoto, type PickedPhoto } from '@/lib/pickPhotos';
import { Button, Text, useTheme } from '@/ui';
import { usePhotoPicker } from './usePhotoPicker';

const NOTICES = {
  limit: en.requests.photos.limit,
  denied: en.requests.photos.denied,
  invalid: en.requests.photos.invalid,
  error: en.requests.photos.uploadError,
} as const;

type Props = { room: number; onPicked: (photos: PickedPhoto[]) => void; disabled?: boolean; onPickingChange?: (picking: boolean) => void };

/** "Add photos" (and "Take photo" on phones). Hidden when no room is left; its notices stay visible. */
export function AddPhotos({ room, onPicked, disabled, onPickingChange }: Props) {
  const { spacing } = useTheme();
  const { pick, picking, notice } = usePhotoPicker(room);
  useEffect(() => onPickingChange?.(picking), [picking, onPickingChange]);
  const go = async (source: 'library' | 'camera') => {
    const photos = await pick(source);
    if (photos.length) onPicked(photos);
  };
  return (
    <View style={{ gap: spacing.sm }}>
      {room > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <Button variant="secondary" title={en.requests.photos.add} onPress={() => void go('library')} disabled={disabled} loading={picking} />
          {canTakePhoto ? (
            <Button variant="secondary" title={en.requests.photos.take} onPress={() => void go('camera')} disabled={disabled || picking} />
          ) : null}
        </View>
      ) : null}
      {notice ? <Text role="alert" tone={notice === 'limit' ? undefined : 'danger'}>{NOTICES[notice]}</Text> : null}
    </View>
  );
}
