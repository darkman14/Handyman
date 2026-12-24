import type { CSSProperties } from 'react';
import type { LinkButtonProps } from './LinkButton';
import { useTheme } from './useTheme';

/** A real anchor styled like Button, so it can be copied, middle-clicked and long-pressed. */
export function LinkButton({ title, href, accessibilityLabel, variant = 'primary' }: LinkButtonProps) {
  const { colors, spacing, radius, type, layout } = useTheme();
  const primary = variant === 'primary';
  const style: CSSProperties = {
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: layout.minTouchTarget,
    minWidth: layout.minTouchTarget,
    paddingLeft: spacing.lg,
    paddingRight: spacing.lg,
    borderRadius: radius.md,
    border: `1px solid ${primary ? colors.primary : colors.border}`,
    backgroundColor: primary ? colors.primary : colors.surface,
    color: primary ? colors.onPrimary : colors.text,
    fontSize: type.label.fontSize,
    lineHeight: `${type.label.lineHeight}px`,
    fontWeight: type.label.fontWeight,
    textDecoration: 'none',
  };
  return (
    <a href={href} aria-label={accessibilityLabel ?? title} style={style}>
      {title}
    </a>
  );
}
