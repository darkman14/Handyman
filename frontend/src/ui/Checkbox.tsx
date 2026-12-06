import { Pressable, Text as RNText, View } from 'react-native';
import { Text } from './Text';
import { useTheme } from './useTheme';

type Props = {
  label: string;
  checked: boolean | 'mixed';
  onPress: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
};

/** A labelled checkbox with a tri-state ("mixed"). The state shows as a glyph, not only as colour. */
export function Checkbox({ label, checked, onPress, accessibilityLabel, disabled }: Props) {
  const { colors, spacing, radius, layout, type } = useTheme();
  const on = checked !== false;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ checked, disabled: !!disabled }}
      aria-checked={checked}
      // react-native-web: Pressable only reacts to Enter; a checkbox must toggle on Space too.
      {...({ onKeyDown: (e: { key?: string; preventDefault?: () => void }) => { if (e.key === ' ' && !disabled) { e.preventDefault?.(); onPress(); } } } as object)}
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
          borderRadius: radius.sm,
          borderColor: on ? colors.primary : colors.border,
          backgroundColor: on ? colors.primary : colors.surface,
        }}
      >
        <RNText style={[type.label, { color: colors.onPrimary }]}>
          {checked === 'mixed' ? '–' : checked ? '✓' : ''}
        </RNText>
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text>{label}</Text>
      </View>
    </Pressable>
  );
}
