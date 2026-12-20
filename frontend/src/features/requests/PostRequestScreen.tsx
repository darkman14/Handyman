import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Controller, useForm, type FieldErrors } from 'react-hook-form';
import { TextInput, View } from 'react-native';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthProvider';
import { useMe, meKey, type Me } from '@/features/me/useMe';
import { serverFieldErrors } from '@/features/profile/profileUtils';
import { TradePicker } from '@/features/trades/TradePicker';
import { en } from '@/i18n/en';
import type { PickedPhoto } from '@/lib/pickPhotos';
import { Button, Card, LoadingScreen, Screen, Text, TextField, useTheme } from '@/ui';
import { AreaField } from './AreaField';
import { PhotosField } from './PhotosField';
import { HOME, postedRoute } from './routes';
import { fill } from './requestUtils';
import { uploadPhotos } from './uploadPhotos';
import { usePostRequest } from './usePostRequest';

const f = en.requests.form;
const optional = (max: number, message: string) => z.string().trim().max(max, message);
const schema = z.object({
  tradeId: z.number().nullable().refine((v) => v !== null, f.tradeError),
  title: z.string().trim().min(3, f.titleError).max(100, f.titleError),
  description: z.string().trim().min(10, f.descriptionError).max(2000, f.descriptionMax),
  areaId: z.number().nullable().refine((v) => v !== null, f.neighborhoodError),
  street: z.string().trim().min(2, f.streetError).max(100, f.streetMax),
  houseNumber: z.string().trim().min(1, f.houseNumberError).max(10, f.houseNumberMax),
  entrance: optional(10, f.shortMax),
  floor: optional(10, f.shortMax),
  apartment: optional(10, f.shortMax),
  addressNote: optional(500, f.noteMax),
});
type Values = z.input<typeof schema>;
type Field = keyof Values;

const FIELDS = ['tradeId', 'title', 'description', 'areaId', 'street', 'houseNumber', 'entrance', 'floor', 'apartment', 'addressNote'] as const;
/** Order of the text inputs on screen: the first one with an error gets focus. */
const FOCUS_ORDER = ['title', 'description', 'street', 'houseNumber', 'entrance', 'floor', 'apartment', 'addressNote'] as const;
const SERVER_MESSAGE: Record<Field, string> = {
  tradeId: f.tradeError,
  title: f.titleError,
  description: f.descriptionError,
  areaId: f.neighborhoodError,
  street: f.streetError,
  houseNumber: f.houseNumberError,
  entrance: f.shortMax,
  floor: f.shortMax,
  apartment: f.shortMax,
  addressNote: f.noteMax,
};

type Phase = 'idle' | 'posting' | 'uploading';

function RequestForm({ me }: { me: Me }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const post = usePostRequest();
  const { spacing } = useTheme();
  const home = me.homeArea ?? null;
  const [areaLabel, setAreaLabel] = useState<string | null>(home ? `${home.name}, ${home.parentName}` : null);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  // Photos are shrunk after they are picked; posting meanwhile would leave them out without a word.
  const [pickingPhotos, setPickingPhotos] = useState(false);
  const [progress, setProgress] = useState<{ n: number; total: number } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const submitting = useRef(false);
  const inputs = useRef<Partial<Record<Field, ComponentRef<typeof TextInput> | null>>>({});

  const { control, handleSubmit, setValue, setError, clearErrors, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      tradeId: null, title: '', description: '', areaId: home ? Number(home.id) : null,
      street: '', houseNumber: '', entrance: '', floor: '', apartment: '', addressNote: '',
    },
  });
  const busy = phase !== 'idle';

  const onInvalid = (errors: FieldErrors<Values>) => {
    const first = FOCUS_ORDER.find((k) => errors[k]);
    if (first) inputs.current[first]?.focus();
  };

  const onFailed = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.status === 409 && error.code === 'rating_pending') return setFormError(f.ratingPending);
      if (error.status === 404 && error.code === 'profile_missing') {
        // Like GET /api/me: the gate sends the person to onboarding once the profile call answers the same.
        void queryClient.invalidateQueries({ queryKey: meKey(session?.user?.id) });
        return setFormError(f.profileMissing);
      }
      if (error.status === 403 && error.code === 'not_allowed') return setFormError(f.notAllowed);
      const bad = serverFieldErrors(error, FIELDS);
      if (bad.length) {
        bad.forEach((k) => setError(k, { message: SERVER_MESSAGE[k] }));
        return onInvalid(Object.fromEntries(bad.map((k) => [k, {}])) as FieldErrors<Values>);
      }
    }
    setFormError(f.saveError);
  };

  const onValid = async (v: Values) => {
    if (submitting.current || pickingPhotos) return;
    submitting.current = true;
    setFormError(null);
    setPhase('posting');
    let job;
    try {
      job = await post.mutateAsync({
        tradeId: v.tradeId as number,
        title: v.title,
        description: v.description,
        areaId: v.areaId as number,
        street: v.street,
        houseNumber: v.houseNumber,
        // Empty optional fields go out as null, never as spaces.
        entrance: v.entrance || null,
        floor: v.floor || null,
        apartment: v.apartment || null,
        addressNote: v.addressNote || null,
      });
    } catch (error) {
      onFailed(error);
      setPhase('idle');
      submitting.current = false;
      return;
    }
    // The request exists now; a failed photo never undoes it (US-0063 AC3).
    let failed = 0;
    if (photos.length) {
      setPhase('uploading');
      failed = (await uploadPhotos(job.id, photos, (n, total) => setProgress({ n, total }))).failed;
    }
    router.replace(postedRoute(failed));
  };

  const submit = () => void handleSubmit(onValid, onInvalid)();
  const field = (name: Exclude<Field, 'tradeId' | 'areaId'>, label: string, extra: Partial<React.ComponentProps<typeof TextField>> = {}) => (
    <Controller
      control={control}
      name={name}
      render={({ field: c, fieldState }) => (
        <TextField
          label={label}
          value={c.value as string}
          onChangeText={c.onChange}
          onBlur={c.onBlur}
          inputRef={(r) => { inputs.current[name] = r; }}
          editable={!busy}
          error={fieldState.error?.message}
          {...extra}
        />
      )}
    />
  );
  const single = { returnKeyType: 'next' as const, onSubmitEditing: submit };

  return (
    <Screen>
      <Card>
        <Text variant="title" role="header">{f.title}</Text>

        <Text variant="heading" role="header">{f.tradeHeading}</Text>
        <Controller
          control={control}
          name="tradeId"
          render={({ field: c, fieldState }) => (
            <TradePicker
              single
              value={c.value === null ? [] : [c.value]}
              onChange={(ids) => c.onChange(ids[0] ?? null)}
              error={fieldState.error?.message}
            />
          )}
        />

        {field('title', f.titleLabel, { placeholder: f.titlePlaceholder, ...single })}
        {field('description', f.descriptionLabel, { multiline: true })}

        <PhotosField photos={photos} onChange={setPhotos} disabled={busy} onPickingChange={setPickingPhotos} />

        <Text variant="heading" role="header">{f.addressHeading}</Text>
        <Controller
          control={control}
          name="areaId"
          render={({ field: c, fieldState }) => (
            <AreaField
              areaId={c.value}
              label={areaLabel}
              disabled={busy}
              error={fieldState.error?.message}
              onSelect={(a) => {
                setAreaLabel(`${a.name}, ${a.parentName}`);
                c.onChange(a.id);
                clearErrors('areaId');
              }}
            />
          )}
        />
        {field('street', f.street, { autoComplete: 'street-address', ...single })}
        {field('houseNumber', f.houseNumber, single)}
        {field('entrance', f.entrance, single)}
        {field('floor', f.floor, single)}
        {field('apartment', f.apartment, single)}
        {field('addressNote', f.note, { multiline: true })}
        <Text muted>{f.noteHelp}</Text>

        {formError ? <Text tone="danger" role="alert">{formError}</Text> : null}
        <View style={{ gap: spacing.sm }}>
          <Button
            title={phase === 'uploading' ? (progress ? fill(f.uploadingProgress, { n: progress.n, total: progress.total }) : f.uploading) : f.submit}
            onPress={submit}
            loading={busy}
            disabled={pickingPhotos}
          />
          <Button variant="secondary" title={f.cancel} onPress={() => router.replace(HOME)} disabled={busy} />
        </View>
      </Card>
    </Screen>
  );
}

/** US-0058: the new-request form. Only clients get it; the neighborhood is pre-filled from their home neighborhood. */
export function PostRequestScreen() {
  const router = useRouter();
  const me = useMe();
  const notClient = !!me.data && me.data.role !== 'client';
  useEffect(() => {
    if (notClient) router.replace(HOME);
  }, [notClient, router]);
  if (me.isPending || notClient) return <LoadingScreen label={f.loading} />;
  if (me.isError || !me.data) {
    return (
      <Screen>
        <Card>
          <Text role="alert">{f.saveError}</Text>
          <Button title={en.requests.retry} onPress={() => void me.refetch()} loading={me.isFetching} />
          <Button variant="secondary" title={f.cancel} onPress={() => router.replace(HOME)} />
        </Card>
      </Screen>
    );
  }
  return <RequestForm me={me.data} />;
}
