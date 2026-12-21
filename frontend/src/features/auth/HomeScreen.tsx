import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { en } from '@/i18n/en';
import { useMe } from '@/features/me/useMe';
import { MyBids } from '@/features/bids/MyBids';
import { useReloadMyBids } from '@/features/bids/useMyBids';
import { OpenJobs } from '@/features/openJobs/OpenJobs';
import { useReloadOpenJobs } from '@/features/openJobs/useOpenJobs';
import { MyRequests } from '@/features/requests/MyRequests';
import { NEW_REQUEST } from '@/features/requests/routes';
import { useReloadMyRequests } from '@/features/requests/useMyRequests';
import { fill } from '@/features/requests/requestUtils';
import { Banner, Button, Card, LoadingScreen, Screen, Text } from '@/ui';
import { useAuth } from './AuthProvider';
import { SignOutControl } from './SignOutControl';
import { PROFILE } from '@/features/profile/routes';
import { formatPhone } from './phone';

/** The "Request posted" banner after the new-request form (`posted=n`: n photos did not upload). */
function postedMessage(failed: number): string {
  if (failed <= 0) return en.requests.posted;
  return failed === 1 ? en.requests.postedPhotosFailedOne : fill(en.requests.postedPhotosFailedMany, { count: failed });
}

// The route guard sends signed-out users to sign-in. Clients also get Post request and My requests.
export function HomeScreen() {
  const { session } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ posted?: string; bidSent?: string }>();
  const me = useMe();
  const reloadRequests = useReloadMyRequests();
  const reloadOpenJobs = useReloadOpenJobs();
  const reloadBids = useReloadMyBids();
  const phone = session?.user?.phone;
  // One-shot: remember the confirmation, then drop the params so a reload or a shared link does not repeat it.
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (params.posted === undefined) return;
    setNotice(postedMessage(Number(params.posted) || 0));
    router.setParams({ posted: undefined } as never);
  }, [params.posted, router]);
  useEffect(() => {
    if (params.bidSent === undefined) return;
    setNotice(en.bids.sent);
    router.setParams({ bidSent: undefined } as never);
  }, [params.bidSent, router]);

  if (me.isPending) return <LoadingScreen label={en.home.loading} />;

  const isClient = !me.isError && me.data?.role === 'client';
  const isWorker = !me.isError && me.data?.role === 'worker';
  const approved = isWorker && !!me.data?.worker?.approved;
  const refresh = () => {
    void me.refetch();
    if (isClient) void reloadRequests();
    if (approved) void reloadOpenJobs();
    if (isWorker) void reloadBids();
  };

  return (
    <Screen onRefresh={isClient || isWorker ? refresh : undefined}>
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
            ) : isWorker ? null : (
              <Text muted>{en.home.placeholder}</Text>
            )}
            {isClient || isWorker ? null : <Button title={en.profile.open} onPress={() => router.push(PROFILE)} />}
          </>
        )}
        {isClient || isWorker ? null : <SignOutControl />}
      </Card>
      {isWorker ? (
        <>
          {approved ? <OpenJobs /> : null}
          <MyBids />
          <Button variant="secondary" title={en.home.refresh} onPress={refresh} />
          <Card>
            <Button variant="secondary" title={en.profile.open} onPress={() => router.push(PROFILE)} />
            <SignOutControl />
          </Card>
        </>
      ) : null}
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
