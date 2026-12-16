import { useId, type ComponentRef, type Ref } from 'react';
import { Text, TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from './useTheme';

type Props = Omit<TextInputProps, 'style'> & { label: string; error?: string; inputRef?: Ref<ComponentRef<typeof TextInput>> };

export function TextField({ label, error, inputRef, ...rest }: Props) {
  const errorId = `${useId()}-error`;
  const { colors, spacing, radius, type, layout } = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={[type.label, { color: colors.text }]}>{label}</Text>
      <TextInput
        ref={inputRef}
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
        {...rest}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        style={[
          type.body,
          {
            minHeight: rest.multiline ? layout.minTouchTarget * 2 : layout.minTouchTarget,
            ...(rest.multiline ? { paddingVertical: spacing.sm, textAlignVertical: 'top' as const } : {}),
            paddingHorizontal: spacing.md,
            color: colors.text,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderRadius: radius.md,
            borderColor: error ? colors.danger : colors.border,
          },
        ]}
      />
      {error ? (
        <Text nativeID={errorId} role="alert" style={[type.caption, { color: colors.danger }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
