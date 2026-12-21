import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { bidRoute } from '@/features/bids/routes';
import { useAuth } from '@/features/auth/AuthProvider';
import { meKey } from '@/features/me/useMe';
import { fill, formatDate } from '@/features/requests/requestUtils';
import { en } from '@/i18n/en';
import { Banner, Button, Card, LoadingScreen, Text, useTheme } from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useOpenJobs, type OpenJob } from './useOpenJobs';

const t = en.openJobs;

function Row({ job }: { job: OpenJob }) {
  const router = useRouter();
  const label = fill(t.rowLabel, { number: Number(job.number), title: job.title });
  return (
    <Card accessibilityLabel={fill(t.openLabel, { title: label })} onPress={() => router.push(bidRoute(job.id))}>
      <Text variant="heading">{label}</Text>
      <Text muted>{`${job.trade.name} · ${job.area.name}, ${job.area.parentName}`}</Text>
      <Text>{job.street}</Text>
      <Text muted>{formatDate(job.createdAt)}</Text>
    </Card>
  );
}

const notApproved = (e: unknown) => e instanceof ApiError && e.status === 403 && e.code === 'worker_not_approved';

/** US-0069/0070/0071: matching open jobs, newest first, "Load more" while the API has another page. */
export function OpenJobs() {
  const { spacing } = useTheme();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const list = useOpenJobs();
  const jobs = list.data?.pages.flatMap((p) => p.items) ?? [];
  const loadMoreFailed = list.isFetchNextPageError;
  const pending = list.isError && !list.data && notApproved(list.error);

  // The app thought the worker was approved; the answer says otherwise, so reload the profile (the home then shows the banner).
  useEffect(() => {
    if (pending) void queryClient.invalidateQueries({ queryKey: meKey(session?.user?.id) });
  }, [pending, queryClient, session?.user?.id]);

  if (pending) return <Banner message={en.home.pendingApproval} />;

  let body;
  if (list.isPending) {
    body = <View style={{ height: spacing.xxl * 4 }}><LoadingScreen label={t.loading} /></View>;
  } else if (list.isError && !list.data) {
    body = (
      <Card>
        <Text role="alert">{t.error}</Text>
        <Button title={t.retry} onPress={() => void list.refetch()} loading={list.isFetching} />
      </Card>
    );
  } else if (jobs.length === 0) {
    body = <Card><Text>{t.empty}</Text></Card>;
  } else {
    body = (
      <View style={{ gap: spacing.md }}>
        {jobs.map((job) => <Row key={job.id} job={job} />)}
        {loadMoreFailed ? <Text role="alert">{t.error}</Text> : null}
        {list.hasNextPage || loadMoreFailed ? (
          <Button
            variant="secondary"
            title={loadMoreFailed ? t.retry : t.loadMore}
            onPress={() => void list.fetchNextPage()}
            loading={list.isFetchingNextPage}
          />
        ) : null}
      </View>
    );
  }

  return (
    <View style={{ gap: spacing.md }}>
      <Text variant="heading" role="header">{t.title}</Text>
      {body}
    </View>
  );
}
