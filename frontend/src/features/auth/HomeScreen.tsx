import { useRouter } from 'expo-router';
import { en } from '@/i18n/en';
import { useMe } from '@/features/me/useMe';
import { Banner, Button, Card, LoadingScreen, Screen, Text } from '@/ui';
import { useAuth } from './AuthProvider';
import { SignOutControl } from './SignOutControl';
import { PROFILE } from '@/features/profile/routes';
import { formatPhone } from './phone';

// Placeholder: the real home comes with E03. The route guard sends signed-out users to sign-in.
export function HomeScreen() {
  const { session } = useAuth();
  const router = useRouter();
  const me = useMe();
  const phone = session?.user?.phone;

  if (me.isPending) return <LoadingScreen label={en.home.loading} />;

  return (
    <Screen>
      <Card>
        <Text variant="title" role="header">{en.home.title}</Text>
        {me.isError ? (
          <>
            <Text role="alert">{en.home.error}</Text>
            <Button title={en.home.retry} onPress={() => void me.refetch()} loading={me.isFetching} />
          </>
        ) : (
          <>
            <Text variant="heading">
              {me.data?.name ? en.home.greeting.replace('{name}', me.data.name) : en.home.greetingNoName}
            </Text>
            {me.data?.role === 'worker' && me.data.worker && !me.data.worker.approved ? (
              <Banner message={en.home.pendingApproval} />
            ) : null}
            {phone ? <Text>{en.home.signedInAs.replace('{phone}', formatPhone(phone))}</Text> : null}
            <Text muted>{en.home.placeholder}</Text>
            <Button title={en.profile.open} onPress={() => router.push(PROFILE)} />
          </>
        )}
        <SignOutControl />
      </Card>
    </Screen>
  );
}
