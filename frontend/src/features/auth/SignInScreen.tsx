import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { en } from '@/i18n/en';
import { Banner, Button, Card, Screen, Text, TextField } from '@/ui';
import { useAuth } from './AuthProvider';
import { normalizeSerbianPhone, SERBIA_PREFIX } from './phone';
import { safeRedirect } from './redirect';
import { useRequestCode } from './useRequestCode';

const schema = z.object({
  phone: z.string().refine((v) => normalizeSerbianPhone(v) !== null, en.auth.invalidPhone),
});
type Values = z.infer<typeof schema>;

export function SignInScreen() {
  const router = useRouter();
  const { sessionEnded } = useAuth();
  const { phone: param, redirect } = useLocalSearchParams<{ phone?: string; redirect?: string }>();
  const safeTarget = safeRedirect(redirect);
  const initialPhone = (typeof param === 'string' && normalizeSerbianPhone(param)) || SERBIA_PREFIX;
  const { requestCode, loading, error } = useRequestCode();
  const { control, handleSubmit } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { phone: initialPhone },
  });

  const onSubmit = handleSubmit(async ({ phone }) => {
    const normalized = normalizeSerbianPhone(phone);
    if (!normalized) return;
    if (await requestCode(normalized)) {
      router.push({ pathname: '/code' as '/', params: { phone: normalized, ...(safeTarget ? { redirect: safeTarget } : {}) } });
    }
  });

  return (
    <Screen>
      {sessionEnded ? <Banner message={en.session.ended} /> : null}
      <Card>
        <Text variant="title" role="header">{en.auth.signInTitle}</Text>
        <Text muted>{en.auth.signInHelp}</Text>
        <Controller
          control={control}
          name="phone"
          render={({ field, fieldState }) => (
            <TextField
              label={en.auth.phoneLabel}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              autoComplete="tel"
              returnKeyType="go"
              onSubmitEditing={() => void onSubmit()}
              editable={!loading}
              error={fieldState.error?.message}
            />
          )}
        />
        {error ? (
          <Text tone="danger" role="alert">
            {error === 'rateLimited' ? en.auth.rateLimited : en.auth.sendFailed}
          </Text>
        ) : null}
        <Button title={en.auth.sendCode} onPress={onSubmit} loading={loading} />
      </Card>
    </Screen>
  );
}
