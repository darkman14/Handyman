import { Image, Pressable } from 'react-native';
import { useTheme } from './useTheme';

type Props = { uri: string; accessibilityLabel: string; onPress?: () => void };

/** A square thumbnail. Tappable (to open it full size) when `onPress` is given. */
export function Photo({ uri, accessibilityLabel, onPress }: Props) {
  const { colors, radius, layout } = useTheme();
  const image = (
    <Image
      source={{ uri }}
      accessibilityLabel={onPress ? undefined : accessibilityLabel}
      style={{ width: layout.thumbnail, height: layout.thumbnail, borderRadius: radius.md, backgroundColor: colors.border }}
    />
  );
  if (!onPress) return image;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}>
      {image}
    </Pressable>
  );
}
