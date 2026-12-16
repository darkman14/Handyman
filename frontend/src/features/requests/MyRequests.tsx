import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { en } from '@/i18n/en';
import { Badge, Button, Card, LoadingScreen, Text, useTheme } from '@/ui';
import { bidCountLabel, fill, formatDate, statusLabel, type ClientJob } from './requestUtils';
import { requestRoute } from './routes';
import { useMyRequests, useReloadMyRequests } from './useMyRequests';

const t = en.requests;

function Row({ job }: { job: ClientJob }) {
  const router = useRouter();
  const { spacing } = useTheme();
  const number = Number(job.number);
  const label = `${fill(t.rowLabel, { number, title: job.title })}. ${statusLabel(job.status)}. ${bidCountLabel(Number(job.bidCount))}`;
  return (
    <Card accessibilityLabel={label} onPress={() => router.push(requestRoute(job.id))}>
      <Text variant="heading">{fill(t.rowLabel, { number, title: job.title })}</Text>
      <Text muted>{`${job.trade.name} · ${job.area.name}`}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md }}>
        <Badge label={statusLabel(job.status)} />
        <Text>{bidCountLabel(Number(job.bidCount))}</Text>
        <Text muted>{formatDate(job.createdAt)}</Text>
      </View>
    </Card>
  );
}

/** US-0057: the client's requests, newest first, with a "Load more" button while the API has another page. */
export function MyRequests() {
  const { spacing } = useTheme();
  const list = useMyRequests();
  const reload = useReloadMyRequests();
  const jobs = list.data?.pages.flatMap((p) => p.items) ?? [];
  const loadMoreFailed = list.isFetchNextPageError;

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
    body = (
      <Card>
        <Text>{t.empty}</Text>
      </Card>
    );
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
      <Text variant="heading" role="header">{t.myRequests}</Text>
      {body}
      {!list.isPending ? <Button variant="secondary" title={t.refresh} onPress={() => void reload()} loading={list.isRefetching && !list.isFetchingNextPage} /> : null}
    </View>
  );
}

