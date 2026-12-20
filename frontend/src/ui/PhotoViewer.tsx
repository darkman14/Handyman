import { Image, Modal, View } from 'react-native';
import { useEscapeKey } from '@/lib/useEscapeKey';
import { Button } from './Button';
import { useTheme } from './useTheme';

type Props = { uri: string | null; accessibilityLabel: string; closeLabel: string; onClose: () => void };

/** A photo at full size over a scrim, with Close (Escape closes on web). */
export function PhotoViewer({ uri, accessibilityLabel, closeLabel, onClose }: Props) {
  const { colors, spacing } = useTheme();
  useEscapeKey(uri !== null, onClose);
  return (
    <Modal visible={uri !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View
        accessibilityViewIsModal
        aria-modal
        style={{ flex: 1, padding: spacing.lg, gap: spacing.lg, justifyContent: 'center', backgroundColor: colors.scrim }}
      >
        {uri ? <Image source={{ uri }} accessibilityLabel={accessibilityLabel} resizeMode="contain" style={{ flex: 1 }} /> : null}
        <Button title={closeLabel} onPress={onClose} />
      </View>
    </Modal>
  );
}
