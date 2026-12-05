import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { useTheme } from './useTheme';

type Props = { title: string; description?: string; onPress: () => void; accessibilityLabel?: string };

/** A large tappable option: a title with optional sub-text. */
export function ChoiceCard({ title, description, onPress, accessibilityLabel }: Props) {
  const { colors, spacing, radius, layout } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: layout.minTouchTarget,
        minWidth: layout.minTouchTarget,
        padding: spacing.lg,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.primary,
        backgroundColor: colors.surface,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ gap: spacing.xs }}>
        <Text variant="heading">{title}</Text>
        {description ? <Text muted>{description}</Text> : null}
      </View>
    </Pressable>
  );
}
