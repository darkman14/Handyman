import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { useMe, type Me } from '@/features/me/useMe';
import { en } from '@/i18n/en';
import { Button, Card, LoadingScreen, Screen, Text, TextField } from '@/ui';
import { serverFieldErrors } from './profileUtils';
import { PROFILE, PROFILE_SAVED } from './routes';
import { usePutMe } from './usePutMe';

const schema = z.object({
  name: z.string().trim().min(2, en.onboarding.nameError).max(60, en.onboarding.nameError),
  bio: z.string().max(en.onboarding.bioMax, en.profile.bioError),
});
type Values = z.infer<typeof schema>;
const FIELDS = ['name', 'bio'] as const;

function EditForm({ me }: { me: Me }) {
  const router = useRouter();
  const save = usePutMe();
  const worker = me.role === 'worker' && me.worker ? me.worker : null;
  const submitting = useRef(false);
  const initial: Values = { name: me.name, bio: worker?.bio ?? '' };
  const { control, handleSubmit, watch, setError } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: initial });
  const values = watch();
  const unchanged = values.name.trim() === me.name && values.bio.trim() === initial.bio.trim();

  const onSave = handleSubmit((v) => {
    if (submitting.current) return;
    submitting.current = true;
    // Trades and coverage are left out on purpose: omitted means unchanged, so approval is untouched.
    const body = worker ? { name: v.name.trim(), bio: v.bio.trim() } : { name: v.name.trim() };
    save.mutate(body, {
      onSuccess: () => router.replace(PROFILE_SAVED),
      onError: (error) => {
        const bad = serverFieldErrors(error, FIELDS);
        if (bad.includes('name')) setError('name', { message: en.onboarding.nameError });
        if (bad.includes('bio')) setError('bio', { message: en.profile.bioError });
      },
      onSettled: () => (submitting.current = false),
    });
  });

  const genericError = save.isError && serverFieldErrors(save.error, FIELDS).length === 0;

  return (
    <Screen>
      <Card>
        <Text variant="title" role="header">{en.profile.editTitle}</Text>
        <Controller
          control={control}
          name="name"
          render={({ field, fieldState }) => (
            <TextField
              label={en.onboarding.nameLabel}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              autoComplete="name"
              textContentType="name"
              returnKeyType={worker ? 'next' : 'go'}
              onSubmitEditing={worker ? undefined : () => void onSave()}
              editable={!save.isPending}
              error={fieldState.error?.message}
            />
          )}
        />
        {worker ? (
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
                  editable={!save.isPending}
                  error={fieldState.error?.message}
                />
                <Text muted>
                  {en.onboarding.bioCounter.replace('{count}', String(field.value.length)).replace('{max}', String(en.onboarding.bioMax))}
                </Text>
              </>
            )}
          />
        ) : null}
        {genericError ? <Text tone="danger" role="alert">{en.profile.saveError}</Text> : null}
        <Button title={en.profile.save} onPress={() => void onSave()} loading={save.isPending} disabled={unchanged} />
        <Button variant="secondary" title={en.profile.cancel} onPress={() => router.replace(PROFILE)} disabled={save.isPending} />
      </Card>
    </Screen>
  );
}

/** US-0026: name (everyone) and bio (workers). Edits live only in this form until saved. */
export function EditProfileScreen() {
  const router = useRouter();
  const me = useMe();
  if (me.isPending) return <LoadingScreen label={en.profile.loading} />;
  if (me.isError || !me.data) {
    return (
      <Screen>
        <Card>
          <Text role="alert">{en.profile.error}</Text>
          <Button title={en.profile.retry} onPress={() => void me.refetch()} loading={me.isFetching} />
          <Button variant="secondary" title={en.profile.cancel} onPress={() => router.replace(PROFILE)} />
        </Card>
      </Screen>
    );
  }
  return <EditForm me={me.data} />;
}
