import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AreaPicker } from '@/features/areas/AreaPicker';
import { useMe, type Me } from '@/features/me/useMe';
import { TradePicker } from '@/features/trades/TradePicker';
import { en } from '@/i18n/en';
import { Banner, Button, Card, ConfirmDialog, LoadingScreen, Screen, Text } from '@/ui';
import { sameSet, serverFieldErrors } from './profileUtils';
import { PROFILE, PROFILE_SAVED } from './routes';
import { usePutMe } from './usePutMe';

type Worker = NonNullable<Me['worker']>;
const FIELDS = ['tradeIds', 'areaIds'] as const;

function WorkForm({ worker, name }: { worker: Worker; name: string }) {
  const router = useRouter();
  const save = usePutMe();
  const storedTrades = worker.trades.map((t) => Number(t.id));
  const storedAreas = worker.areas.map((a) => Number(a.id));
  const [tradeIds, setTradeIds] = useState(storedTrades);
  const [areaIds, setAreaIds] = useState(storedAreas);
  const [tradesError, setTradesError] = useState(false);
  const [areasError, setAreasError] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const submitting = useRef(false);

  const changed = !sameSet(tradeIds, storedTrades) || !sameSet(areaIds, storedAreas);
  const needsReapproval = worker.approved && changed;

  const send = () => {
    if (submitting.current) return;
    submitting.current = true;
    // The API validates the name on every PUT, so send the stored one; bio and role are left out (unchanged).
    save.mutate(
      { name, tradeIds, areaIds },
      {
        onSuccess: () => router.replace(PROFILE_SAVED),
        onError: (error) => {
          const bad = serverFieldErrors(error, FIELDS);
          setTradesError(bad.includes('tradeIds'));
          setAreasError(bad.includes('areaIds'));
        },
        onSettled: () => (submitting.current = false),
      },
    );
  };

  const onSave = () => {
    const noTrades = tradeIds.length === 0;
    const noAreas = areaIds.length === 0;
    setTradesError(noTrades);
    setAreasError(noAreas);
    if (noTrades || noAreas) return;
    if (needsReapproval) setConfirming(true);
    else send();
  };

  const onConfirm = () => {
    setConfirming(false);
    send();
  };

  const genericError = save.isError && serverFieldErrors(save.error, FIELDS).length === 0;

  return (
    <Screen>
      <Card>
        <Text variant="title" role="header">{en.profile.workTitle}</Text>
        {needsReapproval ? <Banner message={en.profile.reapprovalInfo} /> : null}
        <Text variant="heading" role="header">{en.profile.tradesHeading}</Text>
        <TradePicker
          value={tradeIds}
          onChange={(ids) => { setTradeIds(ids); if (ids.length) setTradesError(false); }}
          error={tradesError ? en.onboarding.tradesError : undefined}
        />
        <Text variant="heading" role="header">{en.profile.areasHeading}</Text>
        <AreaPicker
          value={areaIds}
          onChange={(ids) => { setAreaIds(ids); if (ids.length) setAreasError(false); }}
          preloadIds={worker.areas.map((a) => Number(a.parentId))}
          error={areasError ? en.onboarding.areasError : undefined}
        />
        {genericError ? <Text tone="danger" role="alert">{en.profile.saveError}</Text> : null}
        <Button title={en.profile.save} onPress={onSave} loading={save.isPending} disabled={!changed} />
        <Button variant="secondary" title={en.profile.cancel} onPress={() => router.replace(PROFILE)} disabled={save.isPending} />
      </Card>
      <ConfirmDialog
        visible={confirming}
        title={en.profile.confirmTitle}
        message={en.profile.confirmBody}
        confirmLabel={en.profile.confirmSave}
        cancelLabel={en.profile.cancel}
        onConfirm={onConfirm}
        onCancel={() => setConfirming(false)}
      />
    </Screen>
  );
}

/** US-0027: a worker changes trades and covered neighborhoods; an approved worker confirms the re-approval first. */
export function EditWorkScreen() {
  const router = useRouter();
  const me = useMe();
  const notWorker = !!me.data && !(me.data.role === 'worker' && me.data.worker);
  useEffect(() => {
    if (notWorker) router.replace(PROFILE);
  }, [notWorker, router]);
  if (me.isPending || notWorker) return <LoadingScreen label={en.profile.loading} />;
  const worker = me.data?.role === 'worker' ? me.data.worker : null;
  if (me.isError || !worker) {
    return (
      <Screen>
        <Card>
          <Text role="alert">{en.profile.error}</Text>
          {me.isError ? <Button title={en.profile.retry} onPress={() => void me.refetch()} loading={me.isFetching} /> : null}
          <Button variant="secondary" title={en.profile.cancel} onPress={() => router.replace(PROFILE)} />
        </Card>
      </Screen>
    );
  }
  return <WorkForm worker={worker} name={me.data!.name} />;
}
