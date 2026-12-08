import { zodResolver } from '@hookform/resolvers/zod';
import { useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { SignOutControl } from '@/features/auth/SignOutControl';
import { AreaPicker } from '@/features/areas/AreaPicker';
import { serverFieldErrors } from '@/features/profile/profileUtils';
import { usePutMe } from '@/features/profile/usePutMe';
import { TradePicker } from '@/features/trades/TradePicker';
import { en } from '@/i18n/en';
import { Button, Card, ChoiceCard, Screen, Text, TextField } from '@/ui';

type Role = 'client' | 'worker';
type Step = 'role' | 'about' | 'trades' | 'areas';

const schema = z.object({
  name: z.string().trim().min(2, en.onboarding.nameError).max(60, en.onboarding.nameError),
  bio: z.string().max(en.onboarding.bioMax),
});
type Values = z.infer<typeof schema>;
const FIELDS = ['name', 'bio'] as const;

/** Onboarding: role choice, then name (client) or name, trades and coverage (worker). Nothing is saved until the last step. */
export function OnboardingScreen() {
  const save = usePutMe();
  const [role, setRole] = useState<Role | null>(null);
  const [step, setStep] = useState<Step>('role');
  const [tradeIds, setTradeIds] = useState<number[]>([]);
  const [areaIds, setAreaIds] = useState<number[]>([]);
  const [tradesError, setTradesError] = useState(false);
  const [areasError, setAreasError] = useState(false);
  const submitting = useRef(false);
  const { control, handleSubmit, watch, setError } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', bio: '' },
  });
  const bio = watch('bio');

  const submit = (values: Values, worker: boolean) => {
    if (submitting.current || !role) return;
    submitting.current = true;
    const name = values.name.trim();
    const body = worker
      ? { role, name, ...(values.bio.trim() ? { bio: values.bio.trim() } : {}), tradeIds, areaIds }
      : { role, name };
    save.mutate(body, {
      onError: (error) => {
        const bad = serverFieldErrors(error, FIELDS);
        if (bad.includes('name')) setError('name', { message: en.onboarding.nameError });
        if (bad.includes('bio')) setError('bio', { message: en.profile.bioError });
        if (bad.length) setStep('about');
      },
      onSettled: () => (submitting.current = false),
    });
  };

  const choose = (r: Role) => {
    setRole(r);
    setStep('about');
  };
  const back = (to: Step) => () => {
    save.reset();
    setStep(to);
  };

  const onAbout = handleSubmit((values) => {
    if (role === 'worker') setStep('trades');
    else submit(values, false);
  });
  const onTrades = () => {
    if (tradeIds.length === 0) return setTradesError(true);
    setStep('areas');
  };
  const onAreas = handleSubmit((values) => {
    if (areaIds.length === 0) return setAreasError(true);
    submit(values, true);
  });

  const saveError = save.isError && serverFieldErrors(save.error, FIELDS).length === 0 ? <Text tone="danger" role="alert">{en.onboarding.saveError}</Text> : null;

  return (
    <Screen>
      {step === 'role' ? (
        <Card>
          <Text variant="title" role="header">{en.onboarding.title}</Text>
          <Text variant="heading">{en.onboarding.question}</Text>
          <ChoiceCard title={en.onboarding.client} description={en.onboarding.clientHint} onPress={() => choose('client')} />
          <ChoiceCard title={en.onboarding.worker} description={en.onboarding.workerHint} onPress={() => choose('worker')} />
          <Text muted>{en.onboarding.permanent}</Text>
        </Card>
      ) : null}

      {step === 'about' ? (
        <Card>
          <Text variant="title" role="header">{en.onboarding.aboutTitle}</Text>
          <Controller
            control={control}
            name="name"
            render={({ field, fieldState }) => (
              <TextField
                label={en.onboarding.nameLabel}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                autoFocus
                autoComplete="name"
                textContentType="name"
                returnKeyType={role === 'worker' ? 'next' : 'go'}
                onSubmitEditing={() => void onAbout()}
                editable={!save.isPending}
                error={fieldState.error?.message}
              />
            )}
          />
          {role === 'worker' ? (
            <Controller
              control={control}
              name="bio"
              render={({ field, fieldState }) => (
                <>
                  <TextField
                    label={en.onboarding.bioLabel}
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    multiline
                    maxLength={en.onboarding.bioMax}
                    error={fieldState.error?.message}
                  />
                  <Text muted>{en.onboarding.bioCounter.replace('{count}', String(bio.length)).replace('{max}', String(en.onboarding.bioMax))}</Text>
                </>
              )}
            />
          ) : null}
          {saveError}
          <Button
            title={role === 'worker' ? en.onboarding.next : en.onboarding.createProfile}
            onPress={() => void onAbout()}
            loading={save.isPending}
          />
          <Button variant="secondary" title={en.onboarding.back} onPress={() => { setStep('role'); setRole(null); }} disabled={save.isPending} />
        </Card>
      ) : null}

      {step === 'trades' ? (
        <Card>
          <Text variant="title" role="header">{en.onboarding.tradesTitle}</Text>
          <TradePicker
            value={tradeIds}
            onChange={(ids) => { setTradeIds(ids); if (ids.length) setTradesError(false); }}
            error={tradesError ? en.onboarding.tradesError : undefined}
          />
          <Button title={en.onboarding.next} onPress={onTrades} />
          <Button variant="secondary" title={en.onboarding.back} onPress={back('about')} />
        </Card>
      ) : null}

      {step === 'areas' ? (
        <Card>
          <Text variant="title" role="header">{en.onboarding.areasTitle}</Text>
          <AreaPicker
            value={areaIds}
            onChange={(ids) => { setAreaIds(ids); if (ids.length) setAreasError(false); }}
            error={areasError ? en.onboarding.areasError : undefined}
          />
          {saveError}
          <Button title={en.onboarding.createProfile} onPress={() => void onAreas()} loading={save.isPending} />
          <Button variant="secondary" title={en.onboarding.back} onPress={back('trades')} disabled={save.isPending} />
        </Card>
      ) : null}

      <SignOutControl />
    </Screen>
  );
}
