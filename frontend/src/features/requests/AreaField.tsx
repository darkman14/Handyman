import { useState } from 'react';
import { View } from 'react-native';
import { SingleAreaPicker, type PickedArea } from '@/features/areas/SingleAreaPicker';
import { en } from '@/i18n/en';
import { Button, Text, useTheme } from '@/ui';

type Props = {
  areaId: number | null;
  label: string | null;
  onSelect: (area: PickedArea) => void;
  error?: string;
  disabled?: boolean;
};

/** The neighborhood of a request: shows "Čubura, Vračar" with Change, and opens the single-choice picker. */
export function AreaField({ areaId, label, onSelect, error, disabled }: Props) {
  const { spacing } = useTheme();
  const [open, setOpen] = useState(false);
  const f = en.requests.form;
  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="label">{f.neighborhood}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md }}>
        <Text>{label ?? f.noNeighborhood}</Text>
        <Button
          variant="secondary"
          title={label ? f.change : f.choose}
          accessibilityLabel={`${label ? f.change : f.choose} ${f.neighborhood.toLowerCase()}`}
          expanded={open}
          onPress={() => setOpen((o) => !o)}
          disabled={disabled}
        />
      </View>
      {open ? (
        <>
          <SingleAreaPicker
            value={areaId}
            onSelect={(a) => {
              onSelect(a);
              setOpen(false);
            }}
          />
        </>
      ) : null}
      {error ? <Text tone="danger" role="alert">{error}</Text> : null}
    </View>
  );
}
