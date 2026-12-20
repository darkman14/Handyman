import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { en } from '@/i18n/en';
import { Button, Checkbox, LoadingScreen, Text, useTheme } from '@/ui';
import { useAreas, type Area } from './useAreas';

type Props = {
  /** Selected neighborhood ids only (municipalities are a shortcut, never stored). */
  value: number[];
  onChange: (ids: number[]) => void;
  error?: string;
  /** Municipality ids to load at once, so a pre-filled selection shows as full or partial (edit screens). */
  preloadIds?: number[];
};

const fill = (template: string, vars: Record<string, string | number>) =>
  Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), template);

type LevelQuery = { isPending: boolean; isFetching: boolean; refetch: () => unknown };

export function LevelState({ query }: { query: LevelQuery }) {
  const { spacing } = useTheme();
  if (query.isPending) return <View style={{ height: spacing.xxl * 3 }}><LoadingScreen label={en.onboarding.areasLoading} /></View>;
  return (
    <View style={{ gap: spacing.sm }}>
      <Text role="alert">{en.onboarding.loadError}</Text>
      <Button variant="secondary" title={en.onboarding.retry} onPress={() => void query.refetch()} loading={query.isFetching} />
    </View>
  );
}

function MunicipalityRow({ area, value, onChange, preloadIds }: { area: Area } & Omit<Props, 'error'>) {
  const { spacing } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [wantAll, setWantAll] = useState(false);
  const children = useAreas(area.id, { enabled: expanded || wantAll || !!preloadIds?.includes(area.id) });
  const ids = children.data?.map((c) => c.id) ?? null;
  const picked = ids ? ids.filter((id) => value.includes(id)).length : 0;
  const state: boolean | 'mixed' = ids && picked === ids.length && ids.length > 0 ? true : picked > 0 ? 'mixed' : false;

  // A tick on a municipality whose neighborhoods are not loaded yet waits for them, then selects all.
  useEffect(() => {
    if (wantAll && ids) {
      setWantAll(false);
      onChange([...new Set([...value, ...ids])]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantAll, ids?.join(',')]);

  const toggleAll = () => {
    if (!ids) return setWantAll(true);
    onChange(state === true ? value.filter((id) => !ids.includes(id)) : [...new Set([...value, ...ids])]);
  };
  const toggleOne = (id: number) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <View style={{ gap: spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
        <Checkbox
          label={area.name}
          accessibilityLabel={fill(en.onboarding.allOf, { name: area.name })}
          checked={state}
          onPress={toggleAll}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          {ids ? <Text muted>{fill(en.onboarding.countOf, { count: picked, total: ids.length })}</Text> : null}
          <Button
            variant="secondary"
            title={expanded ? '−' : '+'}
            accessibilityLabel={fill(expanded ? en.onboarding.hide : en.onboarding.show, { name: area.name })}
            expanded={expanded}
            onPress={() => setExpanded((e) => !e)}
          />
        </View>
      </View>
      {expanded ? (
        <View style={{ paddingLeft: spacing.xl, gap: spacing.xs }}>
          {children.isPending || children.isError ? (
            <LevelState query={children} />
          ) : children.data.length === 0 ? (
            <Text muted>{en.onboarding.areasEmpty}</Text>
          ) : (
            children.data.map((n) => (
              <Checkbox key={n.id} label={n.name} checked={value.includes(n.id)} onPress={() => toggleOne(n.id)} />
            ))
          )}
        </View>
      ) : null}
      {!expanded && wantAll && children.isError ? <LevelState query={children} /> : null}
    </View>
  );
}

function Municipalities({ cityId, value, onChange, preloadIds }: { cityId: number } & Omit<Props, 'error'>) {
  const { spacing } = useTheme();
  const list = useAreas(cityId);
  if (list.isPending || list.isError) return <LevelState query={list} />;
  if (list.data.length === 0) return <Text muted>{en.onboarding.areasEmpty}</Text>;
  return (
    <View style={{ gap: spacing.xs }}>
      {list.data.map((m) => <MunicipalityRow key={m.id} area={m} value={value} onChange={onChange} preloadIds={preloadIds} />)}
    </View>
  );
}

function CityRow({ city, value, onChange, preloadIds }: { city: Area } & Omit<Props, 'error'>) {
  const { spacing } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: spacing.xs }}>
      <Button
        variant="secondary"
        title={city.name}
        accessibilityLabel={fill(open ? en.onboarding.hideArea : en.onboarding.showArea, { name: city.name })}
        expanded={open}
        onPress={() => setOpen((o) => !o)}
      />
      {open ? <Municipalities cityId={city.id} value={value} onChange={onChange} preloadIds={preloadIds} /> : null}
    </View>
  );
}

/** City -> municipality -> neighborhoods. Levels load lazily; only neighborhood ids are selected. */
export function AreaPicker({ value, onChange, error, preloadIds }: Props) {
  const { spacing } = useTheme();
  const cities = useAreas(null);
  const summary = value.length === 1 ? en.onboarding.selectedOne : fill(en.onboarding.selectedMany, { count: value.length });

  return (
    <View style={{ gap: spacing.sm }}>
      <Text muted>{summary}</Text>
      {cities.isPending || cities.isError ? (
        <LevelState query={cities} />
      ) : cities.data.length === 0 ? (
        <Text muted>{en.onboarding.areasEmpty}</Text>
      ) : cities.data.length === 1 ? (
        <Municipalities cityId={cities.data[0].id} value={value} onChange={onChange} preloadIds={preloadIds} />
      ) : (
        cities.data.map((c) => <CityRow key={c.id} city={c} value={value} onChange={onChange} preloadIds={preloadIds} />)
      )}
      {error ? <Text tone="danger" role="alert">{error}</Text> : null}
    </View>
  );
}
