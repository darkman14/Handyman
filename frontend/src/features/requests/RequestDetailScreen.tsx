import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { en } from '@/i18n/en';
import { Badge, Button, Card, LoadingScreen, Photo, PhotoViewer, Screen, Text, useTheme } from '@/ui';
import { AddPhotos } from './AddPhotos';
import {
  arrivalLabel, fill, floorLine, formatDate, formatMoney, statusLabel, timeAgo,
  type ClientBid, type ClientJob,
} from './requestUtils';
import { HOME } from './routes';
import { isRequestNotFound, useMyRequest } from './useMyRequest';
import { useAddPhotos } from './useAddPhotos';
import { MAX_PHOTOS } from './usePhotoPicker';

const d = en.requests.detail;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const { spacing } = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <Text variant="heading" role="header">{title}</Text>
      {children}
    </View>
  );
}

function BidCard({ bid }: { bid: ClientBid }) {
  const count = Number(bid.workerRatingCount);
  const average = bid.workerRatingAverage === null ? null : Number(bid.workerRatingAverage);
  const outcome = bid.status === 'accepted' ? d.bidAccepted : bid.status === 'rejected' ? d.bidRejected : null;
  return (
    <Card>
      <Text variant="label">{bid.workerName}</Text>
      <Text muted>{average !== null && count > 0 ? `★ ${average.toFixed(1)} (${count})` : d.noRatings}</Text>
      <Text>{arrivalLabel(bid.arrivalWindowStart, bid.arrivalWindowEnd)}</Text>
      <Text>{fill(d.diagnosticFee, { amount: formatMoney(bid.diagnosticFee) })}</Text>
      <Text>{fill(d.hourlyRate, { amount: formatMoney(bid.hourlyRate) })}</Text>
      {bid.note?.trim() ? <Text>{bid.note}</Text> : null}
      <Text muted>{fill(d.sent, { ago: timeAgo(bid.createdAt) })}</Text>
      {outcome ? <Badge label={outcome} tone={bid.status === 'accepted' ? 'success' : 'neutral'} /> : null}
    </Card>
  );
}

function Photos({ job }: { job: ClientJob }) {
  const { spacing } = useTheme();
  const upload = useAddPhotos(job.id);
  const [open, setOpen] = useState<number | null>(null);
  const photos = job.photos ?? [];
  const room = MAX_PHOTOS - photos.length;
  const canAdd = job.status === 'open' && room > 0;
  return (
    <Section title={en.requests.photos.headingDetail}>
      {photos.length === 0 ? <Text muted>{en.requests.photos.none}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
        {photos.map((p, i) => (
          <Photo
            key={p.id}
            uri={p.url}
            accessibilityLabel={fill(en.requests.photos.photoLabel, { n: i + 1, total: photos.length })}
            onPress={() => setOpen(i)}
          />
        ))}
      </View>
      {/* Always mounted: it hides its own buttons at room 0 but keeps its notice ("You can add up to 5 photos."). */}
      <AddPhotos room={canAdd ? room : 0} onPicked={(picked) => void upload.add(picked)} disabled={!!upload.progress} />
      {upload.progress ? (
        <Text>{fill(en.requests.photos.uploadingProgress, { n: upload.progress.n, total: upload.progress.total })}</Text>
      ) : null}
      {upload.message ? <Text role="alert" tone="danger">{upload.message}</Text> : null}
      <PhotoViewer
        uri={open === null ? null : (photos[open]?.url ?? null)}
        accessibilityLabel={open === null ? en.requests.photos.preview : fill(en.requests.photos.photoLabel, { n: open + 1, total: photos.length })}
        closeLabel={en.requests.photos.close}
        onClose={() => setOpen(null)}
      />
    </Section>
  );
}

function JobDetails({ job }: { job: ClientJob }) {
  const { spacing } = useTheme();
  const router = useRouter();
  const line = floorLine(job);
  const bids = job.bids ?? [];
  return (
    <Screen>
      <Card>
        <Text variant="title" role="header">{fill(d.title, { number: Number(job.number) })}</Text>
        <Text variant="heading">{job.title}</Text>
        <Badge label={statusLabel(job.status)} />
        <Text muted>{fill(d.postedOn, { trade: job.trade.name, date: formatDate(job.createdAt) })}</Text>

        <Section title={d.problem}>
          <Text>{job.description}</Text>
        </Section>

        <Section title={d.address}>
          <Text>{`${job.street} ${job.houseNumber}`}</Text>
          {line ? <Text>{line}</Text> : null}
          <Text>{`${job.area.name}, ${job.area.parentName}`}</Text>
          {job.addressNote?.trim() ? <Text>{job.addressNote}</Text> : null}
        </Section>

        <Photos job={job} />

        <Section title={fill(d.bids, { count: bids.length })}>
          {bids.length === 0 ? (
            <Text muted>{d.noBids}</Text>
          ) : (
            <View style={{ gap: spacing.md }}>{bids.map((b) => <BidCard key={b.id} bid={b} />)}</View>
          )}
        </Section>
      </Card>
      <Button variant="secondary" title={d.backShort} onPress={() => (router.canGoBack() ? router.back() : router.replace(HOME))} />
    </Screen>
  );
}

/** US-0062: one of the client's requests with its full address, photos and bids. */
export function RequestDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const job = useMyRequest(typeof id === 'string' ? id : undefined);
  const notAllowed = job.error instanceof ApiError && job.error.code === 'not_allowed';
  useEffect(() => {
    if (notAllowed) router.replace(HOME);
  }, [notAllowed, router]);

  if (job.isPending || notAllowed) return <LoadingScreen label={d.loading} />;
  if (job.isError || !job.data) {
    const missing = isRequestNotFound(job.error);
    return (
      <Screen>
        <Card>
          <Text role="alert">{missing ? d.notFound : d.error}</Text>
          {missing ? null : <Button title={d.retry} onPress={() => void job.refetch()} loading={job.isFetching} />}
          <Button variant="secondary" title={d.back} onPress={() => router.replace(HOME)} />
        </Card>
      </Screen>
    );
  }
  return <JobDetails job={job.data} />;
}
