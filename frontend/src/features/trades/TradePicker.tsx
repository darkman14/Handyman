import { View } from 'react-native';
import { en } from '@/i18n/en';
import { Button, Checkbox, LoadingScreen, Text, useTheme } from '@/ui';
import { useTrades } from './useTrades';

type Props = { value: number[]; onChange: (ids: number[]) => void; error?: string };

/** Multi-select trade list (reused when editing a profile). */
export function TradePicker({ value, onChange, error }: Props) {
  const trades = useTrades();
  const { spacing } = useTheme();
  const toggle = (id: number) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  if (trades.isPending) return <View style={{ height: spacing.xxl * 4 }}><LoadingScreen label={en.onboarding.tradesLoading} /></View>;
  if (trades.isError) {
    return (
      <View style={{ gap: spacing.sm }}>
        <Text role="alert">{en.onboarding.loadError}</Text>
        <Button variant="secondary" title={en.onboarding.retry} onPress={() => void trades.refetch()} loading={trades.isFetching} />
      </View>
    );
  }
  if (trades.data.length === 0) return <Text muted>{en.onboarding.areasEmpty}</Text>;
  return (
    <View accessibilityLabel={en.onboarding.tradesTitle} style={{ gap: spacing.xs }}>
      {trades.data.map((t) => (
        <Checkbox key={t.id} label={t.name} checked={value.includes(t.id)} onPress={() => toggle(t.id)} />
      ))}
      {error ? <Text tone="danger" role="alert">{error}</Text> : null}
    </View>
  );
}
