import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from './useTheme';

type Props = { children: ReactNode; accessibilityLabel?: string; onPress?: () => void };

/** A bordered surface. With `onPress` the whole card is one button (44 px or taller). */
export function Card({ children, accessibilityLabel, onPress }: Props) {
  const { colors, spacing, radius, layout } = useTheme();
  const style = {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  } as const;
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={({ pressed }) => ({ ...style, minHeight: layout.minTouchTarget, opacity: pressed ? 0.85 : 1 })}
      >
        {children}
      </Pressable>
    );
  }
  return (
    <View accessible={!!accessibilityLabel} accessibilityLabel={accessibilityLabel} style={style}>
      {children}
    </View>
  );
}
