import { Button } from './Button';
import type { LinkButtonProps } from './LinkButton';

export function LinkButton({ title, onPress, accessibilityLabel, variant }: LinkButtonProps) {
  return <Button title={title} onPress={onPress} accessibilityLabel={accessibilityLabel} variant={variant} />;
}
