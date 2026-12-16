import { useState } from 'react';
import { View } from 'react-native';
import { en } from '@/i18n/en';
import { Button, Radio, Text, useTheme } from '@/ui';
import { LevelState } from './AreaPicker';
import { useAreas, type Area } from './useAreas';

export type PickedArea = { id: number; name: string; parentId: number; parentName: string };
type Props = { value: number | null; onSelect: (area: PickedArea) => void };

const fill = (template: string, name: string) => template.replace('{name}', name);

function Neighborhoods({ municipality, value, onSelect }: { municipality: Area } & Props) {
  const { spacing } = useTheme();
  const list = useAreas(municipality.id);
  if (list.isPending || list.isError) return <LevelState query={list} />;
  if (list.data.length === 0) return <Text muted>{en.onboarding.areasEmpty}</Text>;
  return (
    <View style={{ paddingLeft: spacing.xl, gap: spacing.xs }}>
      {list.data.map((n) => (
        <Radio
          key={n.id}
          label={n.name}
          selected={value === n.id}
          onPress={() => onSelect({ id: n.id, name: n.name, parentId: municipality.id, parentName: municipality.name })}
        />
      ))}
    </View>
  );
}

function MunicipalityRow({ municipality, value, onSelect }: { municipality: Area } & Props) {
  const { spacing } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: spacing.xs }}>
      <Button
        variant="secondary"
        title={municipality.name}
        accessibilityLabel={fill(open ? en.onboarding.hideArea : en.onboarding.showArea, municipality.name)}
        expanded={open}
        onPress={() => setOpen((o) => !o)}
      />
      {open ? <Neighborhoods municipality={municipality} value={value} onSelect={onSelect} /> : null}
    </View>
  );
}

function Municipalities({ cityId, value, onSelect }: { cityId: number } & Props) {
  const { spacing } = useTheme();
  const list = useAreas(cityId);
  if (list.isPending || list.isError) return <LevelState query={list} />;
  if (list.data.length === 0) return <Text muted>{en.onboarding.areasEmpty}</Text>;
  return (
    <View style={{ gap: spacing.xs }}>
      {list.data.map((m) => <MunicipalityRow key={m.id} municipality={m} value={value} onSelect={onSelect} />)}
    </View>
  );
}

function CityRow({ city, value, onSelect }: { city: Area } & Props) {
  const { spacing } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: spacing.xs }}>
      <Button
        variant="secondary"
        title={city.name}
        accessibilityLabel={fill(open ? en.onboarding.hideArea : en.onboarding.showArea, city.name)}
        expanded={open}
        onPress={() => setOpen((o) => !o)}
      />
      {open ? <Municipalities cityId={city.id} value={value} onSelect={onSelect} /> : null}
    </View>
  );
}

/** Single-choice neighborhood picker: city -> municipality -> neighborhood. No "All of ..." shortcut, only neighborhoods can be chosen. */
export function SingleAreaPicker({ value, onSelect }: Props) {
  const { spacing } = useTheme();
  const cities = useAreas(null);
  if (cities.isPending || cities.isError) return <LevelState query={cities} />;
  if (cities.data.length === 0) return <Text muted>{en.onboarding.areasEmpty}</Text>;
  return (
    <View style={{ gap: spacing.sm }}>
      {cities.data.length === 1 ? (
        <Municipalities cityId={cities.data[0].id} value={value} onSelect={onSelect} />
      ) : (
        cities.data.map((c) => <CityRow key={c.id} city={c} value={value} onSelect={onSelect} />)
      )}
    </View>
  );
}
