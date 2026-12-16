import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { en } from '@/i18n/en';
import { useMe } from '@/features/me/useMe';
import { MyRequests } from '@/features/requests/MyRequests';
import { NEW_REQUEST } from '@/features/requests/routes';
import { useReloadMyRequests } from '@/features/requests/useMyRequests';
import { fill } from '@/features/requests/requestUtils';
import { Banner, Button, Card, LoadingScreen, Screen, Text } from '@/ui';
import { useAuth } from './AuthProvider';
import { SignOutControl } from './SignOutControl';
import { PROFILE } from '@/features/profile/routes';
import { formatPhone } from './phone';

/** The "Request posted" banner after the new-request form (`posted=1`, `failed=n` photos). */
function postedMessage(failed: number): string {
  if (failed <= 0) return en.requests.posted;
  return failed === 1 ? en.requests.postedPhotosFailedOne : fill(en.requests.postedPhotosFailedMany, { count: failed });
}

// The route guard sends signed-out users to sign-in. Clients also get Post request and My requests.
export function HomeScreen() {
  const { session } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ posted?: string; failed?: string }>();
  const me = useMe();
  const reloadRequests = useReloadMyRequests();
  const phone = session?.user?.phone;
  // One-shot: remember the confirmation, then drop the params so a reload or a shared link does not repeat it.
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (params.posted !== '1') return;
    setNotice(postedMessage(Number(params.failed) || 0));
    router.setParams({ posted: undefined, failed: undefined } as never);
  }, [params.posted, params.failed, router]);

  if (me.isPending) return <LoadingScreen label={en.home.loading} />;

  const isClient = !me.isError && me.data?.role === 'client';
  const refresh = () => {
    void me.refetch();
    void reloadRequests();
  };

  return (
    <Screen onRefresh={isClient ? refresh : undefined}>
      <Card>
        <Text variant="title" role="header">{en.home.title}</Text>
        {me.isError ? (
          <>
            <Text role="alert">{en.home.error}</Text>
            <Button title={en.home.retry} onPress={() => void me.refetch()} loading={me.isFetching} />
          </>
        ) : (
          <>
            {notice ? <Banner message={notice} /> : null}
            <Text variant="heading">
              {me.data?.name ? en.home.greeting.replace('{name}', me.data.name) : en.home.greetingNoName}
            </Text>
            {me.data?.role === 'worker' && me.data.worker && !me.data.worker.approved ? (
              <Banner message={en.home.pendingApproval} />
            ) : null}
            {phone ? <Text>{en.home.signedInAs.replace('{phone}', formatPhone(phone))}</Text> : null}
            {isClient ? (
              <Button title={en.requests.postRequest} onPress={() => router.push(NEW_REQUEST)} />
            ) : (
              <Text muted>{en.home.placeholder}</Text>
            )}
            {isClient ? null : <Button title={en.profile.open} onPress={() => router.push(PROFILE)} />}
          </>
        )}
        {isClient ? null : <SignOutControl />}
      </Card>
      {isClient ? (
        <>
          <MyRequests />
          <Card>
            <Button variant="secondary" title={en.profile.open} onPress={() => router.push(PROFILE)} />
            <SignOutControl />
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
