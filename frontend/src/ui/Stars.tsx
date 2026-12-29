import { Pressable, Text, View } from 'react-native';
import { useTheme } from './useTheme';

type Props = { value: number; onChange?: (value: number) => void; disabled?: boolean; invalid?: boolean };

const clamp = (n: number) => Math.min(5, Math.max(1, n));

/**
 * Read-only: one element labelled "Rating 4 of 5". With `onChange`: a radio group whose stars are radios ("4 stars", checked state);
 * on web the arrow keys move the pick and Enter/Space pick the focused star, so nothing depends on colour or a pointer.
 */
export function Stars({ value, onChange, disabled, invalid }: Props) {
  const { colors, type, layout } = useTheme();
  const label = `Rating ${value} of 5`;
  const onKeyDown = (e: { key: string; preventDefault?: () => void }) => {
    if (!onChange || disabled) return;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowUp' ? clamp(value + 1)
      : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? clamp(value - 1)
      : e.key === 'Home' ? 1
      : e.key === 'End' ? 5
      : null;
    if (next === null) return;
    e.preventDefault?.();
    onChange(next);
  };
  // Space is the radio key, but react-native-web's Pressable only turns Enter into a press: pick the star that has focus.
  const onStarKeyDown = (n: number) => (e: { key: string; preventDefault?: () => void }) => {
    if (!onChange || disabled || (e.key !== ' ' && e.key !== 'Spacebar')) return;
    e.preventDefault?.();
    onChange(n);
  };
  const group = onChange
    ? ({ role: 'radiogroup', accessibilityRole: 'radiogroup', 'aria-invalid': invalid || undefined, onKeyDown } as object)
    : {};
  return (
    <View accessible={!onChange} accessibilityLabel={label} aria-label={label} style={{ flexDirection: 'row' }} {...group}>
      {[1, 2, 3, 4, 5].map((n) => {
        const star = (
          <Text style={[type.heading, { color: n <= value ? colors.star : colors.border }]}>
            {n <= value ? '★' : '☆'}
          </Text>
        );
        return onChange ? (
          <Pressable
            key={n}
            accessibilityRole="radio"
            accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}
            accessibilityState={{ checked: n === value, selected: n === value, disabled: !!disabled }}
            aria-checked={n === value}
            disabled={disabled}
            {...({ onKeyDown: onStarKeyDown(n) } as object)}
            onPress={() => onChange(n)}
            style={{
              minWidth: layout.minTouchTarget,
              minHeight: layout.minTouchTarget,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {star}
          </Pressable>
        ) : (
          <View key={n}>{star}</View>
        );
      })}
    </View>
  );
}
