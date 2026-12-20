import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { useTheme } from './useTheme';

type Props = { label: string; selected: boolean; onPress: () => void; accessibilityLabel?: string; disabled?: boolean };

/** One option of a single-choice list. The state shows as a filled dot, not only as colour. */
export function Radio({ label, selected, onPress, accessibilityLabel, disabled }: Props) {
  const { colors, spacing, layout } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, checked: selected, disabled: !!disabled }}
      aria-checked={selected}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: layout.minTouchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexShrink: 1 }}
    >
      <View
        style={{
          width: spacing.xl,
          height: spacing.xl,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 2,
          borderRadius: spacing.xl / 2,
          borderColor: selected ? colors.primary : colors.border,
          backgroundColor: colors.surface,
        }}
      >
        {selected ? <View style={{ width: spacing.md, height: spacing.md, borderRadius: spacing.md / 2, backgroundColor: colors.primary }} /> : null}
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text>{label}</Text>
      </View>
    </Pressable>
  );
}
