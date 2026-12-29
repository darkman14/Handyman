import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { en } from '@/i18n/en';
import { CallSection } from '@/features/calls/CallSection';
import { jobRoute } from '@/features/jobs/routes';
import { isClientShape } from '@/features/jobs/useWorkerJob';
import { Badge, Banner, Button, Card, ConfirmDialog, LoadingScreen, Photo, PhotoViewer, Screen, Text, useTheme } from '@/ui';
import { RatingSection } from '@/features/ratings/RatingSection';
import { AddPhotos } from './AddPhotos';
import {
  arrivalLabel, fill, firstName, floorLine, formatDate, formatMoney, statusLabel, timeAgo,
  type ClientBid, type ClientJob,
} from './requestUtils';
import { HOME } from './routes';
import { isRequestNotFound, useMyRequest } from './useMyRequest';
import { useAddPhotos } from './useAddPhotos';
import { useCancelJob } from './useCancelJob';
import { useFinishJob } from './useFinishJob';
import { useHireBid } from './useHireBid';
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

type Hire = { canHire: boolean; busyId: string | null; locked: boolean; onHire: (bid: ClientBid) => void };

function BidCard({ bid, hire }: { bid: ClientBid; hire: Hire }) {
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
      {bid.status === 'accepted' && bid.workerPhone ? <CallSection name={bid.workerName} phone={bid.workerPhone} /> : null}
      {hire.canHire && bid.status === 'active' ? (
        <Button
          title={fill(d.hire, { name: firstName(bid.workerName) })}
          accessibilityLabel={fill(d.hireLabel, {
            name: firstName(bid.workerName),
            arrival: arrivalLabel(bid.arrivalWindowStart, bid.arrivalWindowEnd).replace(/^Arrives/, 'arrives'),
          })}
          onPress={() => hire.onHire(bid)}
          loading={hire.busyId === bid.id}
          disabled={hire.locked}
        />
      ) : null}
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
  const hireBid = useHireBid(job.id);
  const [asking, setAsking] = useState<ClientBid | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const sending = useRef(false);

  const confirm = async () => {
    const bid = asking;
    setAsking(null);
    if (!bid || sending.current) return;
    sending.current = true;
    setNotice(null);
    try {
      await hireBid.mutateAsync(bid.id);
      setNotice({ text: fill(d.hiredBanner, { name: firstName(bid.workerName) }), error: false });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : null;
      const text =
        code === 'job_not_open' ? d.noLongerOpen
        : code === 'bid_not_active' || code === 'bid_not_found' ? d.workerGone
        : d.hireError;
      setNotice({ text, error: true });
    } finally {
      sending.current = false;
    }
  };
  const cancelJob = useCancelJob(job.id);
  const [cancelling, setCancelling] = useState(false);
  const cancelSending = useRef(false);
  const confirmCancel = async () => {
    setCancelling(false);
    if (cancelSending.current) return;
    cancelSending.current = true;
    setNotice(null);
    try {
      await cancelJob.mutateAsync();
      setNotice({ text: d.cancelledBanner, error: false });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : null;
      setNotice({ text: code === 'job_not_cancellable' ? d.notCancellable : d.cancelError, error: true });
    } finally {
      cancelSending.current = false;
    }
  };
  const finishJob = useFinishJob(job.id);
  const [finishing, setFinishing] = useState(false);
  const finishSending = useRef(false);
  const confirmFinish = async () => {
    setFinishing(false);
    if (finishSending.current) return;
    finishSending.current = true;
    setNotice(null);
    try {
      await finishJob.mutateAsync();
    } catch (e) {
      const stale = e instanceof ApiError && e.code === 'job_not_assigned';
      setNotice({ text: stale ? d.alreadyUpdated : d.finishError, error: true });
    } finally {
      finishSending.current = false;
    }
  };
  const hired = bids.find((b) => b.status === 'accepted');
  const cancelledLine =
    job.status !== 'cancelled' ? null
    : job.cancelledBy === 'worker' ? fill(d.workerCancelled, { name: hired ? firstName(hired.workerName) : '' }).trim()
    : job.cancelledBy === 'client' ? d.youCancelled
    : null;
  const busy = hireBid.isPending || cancelJob.isPending;
  const hire: Hire = {
    canHire: job.status === 'open',
    busyId: hireBid.isPending ? (hireBid.variables ?? null) : null,
    locked: busy,
    onHire: setAsking,
  };
  return (
    <Screen>
      <Card>
        <Text variant="title" role="header">{fill(d.title, { number: Number(job.number) })}</Text>
        <Text variant="heading">{job.title}</Text>
        <Badge label={statusLabel(job.status)} />
        {cancelledLine ? <Text>{cancelledLine}</Text> : null}
        {notice ? (notice.error ? <Text tone="danger" role="alert">{notice.text}</Text> : <Banner message={notice.text} />) : null}
        <Text muted>{fill(d.postedOn, { trade: job.trade.name, date: formatDate(job.createdAt) })}</Text>

        <RatingSection
          jobId={job.id}
          side="client"
          status={job.status}
          myRating={job.myRating}
          otherRating={job.otherRating}
          ratingDueAt={job.ratingDueAt}
          otherName={hired ? firstName(hired.workerName) : ''}
        />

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
            <View style={{ gap: spacing.md }}>{bids.map((b) => <BidCard key={b.id} bid={b} hire={hire} />)}</View>
          )}
        </Section>
      </Card>
      {job.status === 'assigned' ? (
        <Button title={d.finish} onPress={() => setFinishing(true)} loading={finishJob.isPending} disabled={cancelJob.isPending} />
      ) : null}
      {job.status === 'open' || job.status === 'assigned' ? (
        <Button variant="secondary" title={d.cancel} onPress={() => setCancelling(true)} loading={cancelJob.isPending} disabled={hireBid.isPending || finishJob.isPending} />
      ) : null}
      <ConfirmDialog
        visible={finishing}
        title={d.finishTitle}
        message={fill(d.finishBody, { name: hired ? firstName(hired.workerName) : '' })}
        confirmLabel={d.finishConfirm}
        cancelLabel={d.finishCancel}
        onConfirm={() => void confirmFinish()}
        onCancel={() => setFinishing(false)}
      />
      <ConfirmDialog
        visible={cancelling}
        title={d.cancelTitle}
        message={job.status === 'assigned' && hired ? fill(d.cancelAssignedBody, { name: firstName(hired.workerName) }) : d.cancelBody}
        confirmLabel={d.cancelConfirm}
        cancelLabel={d.cancelKeep}
        onConfirm={() => void confirmCancel()}
        onCancel={() => setCancelling(false)}
      />
      <ConfirmDialog
        visible={asking !== null}
        title={asking ? fill(d.hireTitle, { name: firstName(asking.workerName) }) : ''}
        message={asking ? fill(d.hireBody, { name: firstName(asking.workerName) }) : undefined}
        confirmLabel={d.hireConfirm}
        cancelLabel={d.hireCancel}
        onConfirm={() => void confirm()}
        onCancel={() => setAsking(null)}
      />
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
  // A matched worker or bidder gets the worker shape (no `bids`): this is not their request, send them to the job page.
  const workerId = job.data && !isClientShape(job.data) && typeof id === 'string' ? id : null;
  useEffect(() => {
    if (notAllowed) router.replace(HOME);
    else if (workerId) router.replace(jobRoute(workerId));
  }, [notAllowed, workerId, router]);

  if (job.isPending || notAllowed || workerId) return <LoadingScreen label={d.loading} />;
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
