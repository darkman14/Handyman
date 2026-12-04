import { View } from 'react-native';
import { Text } from './Text';
import { useTheme } from './useTheme';

export function Banner({ message }: { message: string }) {
  const { colors, spacing, radius } = useTheme();
  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLabel={message}
      style={{
        backgroundColor: colors.surface,
        borderColor: colors.primary,
        borderWidth: 1,
        borderRadius: radius.md,
        padding: spacing.md,
      }}
    >
      <Text>{message}</Text>
    </View>
  );
}
