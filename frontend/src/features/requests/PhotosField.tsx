import { View } from 'react-native';
import { en } from '@/i18n/en';
import type { PickedPhoto } from '@/lib/pickPhotos';
import { Button, Photo, Text, useTheme } from '@/ui';
import { AddPhotos } from './AddPhotos';
import { MAX_PHOTOS } from './usePhotoPicker';
import { fill } from './requestUtils';

type Props = { photos: PickedPhoto[]; onChange: (photos: PickedPhoto[]) => void; disabled?: boolean; onPickingChange?: (picking: boolean) => void };

/** The form's "Photos (optional)" section: add, thumbnails with Remove, and the counter. */
export function PhotosField({ photos, onChange, disabled, onPickingChange }: Props) {
  const { spacing } = useTheme();
  const t = en.requests.photos;
  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="heading" role="header">{t.heading}</Text>
      <Text muted>{t.help}</Text>
      {photos.length > 0 ? (
        <>
          <Text muted>{fill(t.counter, { count: photos.length, max: MAX_PHOTOS })}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
            {photos.map((p, i) => (
              <View key={p.uri} style={{ gap: spacing.xs }}>
                <Photo uri={p.uri} accessibilityLabel={fill(t.photoLabel, { n: i + 1, total: photos.length })} />
                <Button
                  variant="secondary"
                  title={t.remove}
                  accessibilityLabel={fill(t.removeLabel, { n: i + 1, total: photos.length })}
                  onPress={() => onChange(photos.filter((_, j) => j !== i))}
                  disabled={disabled}
                />
              </View>
            ))}
          </View>
        </>
      ) : null}
      <AddPhotos room={MAX_PHOTOS - photos.length} onPicked={(added) => onChange([...photos, ...added])} disabled={disabled} onPickingChange={onPickingChange} />
    </View>
  );
}
