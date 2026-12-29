import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { bidStatusLabel, bidStatusTone } from '@/features/bids/bidUtils';
import { bidRoute } from '@/features/bids/routes';
import { CallSection } from '@/features/calls/CallSection';
import { RatingSection } from '@/features/ratings/RatingSection';
import { meKey } from '@/features/me/useMe';
import { arrivalLabel, fill, floorLine, formatDate, formatMoney } from '@/features/requests/requestUtils';
import { HOME, requestRoute } from '@/features/requests/routes';
import { en } from '@/i18n/en';
import { Badge, Banner, Button, Card, ConfirmDialog, LoadingScreen, Photo, PhotoViewer, Screen, Text, useTheme } from '@/ui';
import { useCancelWorkerJob } from './useCancelWorkerJob';
import { useFinishWorkerJob } from './useFinishWorkerJob';
import { isClientShape, isJobNotFound, isNotApproved, isNotWorker, useWorkerJob, type WorkerJob } from './useWorkerJob';

const t = en.workerJob;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const { spacing } = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <Text variant="heading" role="header">{title}</Text>
      {children}
    </View>
  );
}

/** "You're hired" for the hired worker on an Assigned job; otherwise the job status (nothing while Open). */
function statusBadge(job: WorkerJob): { label: string; tone: 'neutral' | 'success' } | null {
  switch (job.status) {
    case 'assigned':
      return job.myBid?.status === 'accepted' ? { label: t.status.youreHired, tone: 'success' } : { label: t.status.assigned, tone: 'neutral' };
    case 'done': return { label: t.status.done, tone: 'neutral' };
    case 'closed': return { label: t.status.closed, tone: 'neutral' };
    case 'cancelled': return { label: t.status.cancelled, tone: 'neutral' };
    default: return null;
  }
}

function Photos({ job }: { job: WorkerJob }) {
  const { spacing } = useTheme();
  const [open, setOpen] = useState<number | null>(null);
  const photos = job.photos ?? [];
  return (
    <Section title={t.photos}>
      {photos.length === 0 ? <Text muted>{t.noPhotos}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
        {photos.map((p, i) => (
          <Photo key={p.id} uri={p.url} accessibilityLabel={fill(t.photoLabel, { n: i + 1, total: photos.length })} onPress={() => setOpen(i)} />
        ))}
      </View>
      <PhotoViewer
        uri={open === null ? null : (photos[open]?.url ?? null)}
        accessibilityLabel={open === null ? t.photoPreview : fill(t.photoLabel, { n: open + 1, total: photos.length })}
        closeLabel={t.photoClose}
        onClose={() => setOpen(null)}
      />
    </Section>
  );
}

function JobPage({ job, onRefresh, refreshing }: { job: WorkerJob; onRefresh: () => void; refreshing: boolean }) {
  const router = useRouter();
  const badge = statusBadge(job);
  const line = floorLine({ entrance: job.entrance ?? null, floor: job.floor ?? null, apartment: job.apartment ?? null });
  const bid = job.myBid;
  const canBid = job.status === 'open' && !bid;
  const hired = job.status === 'assigned' && bid?.status === 'accepted';
  const clientFirst = job.client?.name.trim().split(/\s+/)[0] ?? '';
  const cancelJob = useCancelWorkerJob(job.id);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const confirmCancel = async () => {
    setAsking(false);
    if (sending.current) return;
    sending.current = true;
    setError(null);
    try {
      await cancelJob.mutateAsync();
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'job_not_cancellable' ? t.notCancellable : t.cancelError);
    } finally {
      sending.current = false;
    }
  };
  const finishJob = useFinishWorkerJob(job.id);
  const [finishing, setFinishing] = useState(false);
  const finishSending = useRef(false);
  const confirmFinish = async () => {
    setFinishing(false);
    if (finishSending.current) return;
    finishSending.current = true;
    setError(null);
    try {
      await finishJob.mutateAsync();
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'job_not_assigned' ? t.alreadyUpdated : t.finishError);
    } finally {
      finishSending.current = false;
    }
  };
  const cancelledLine =
    job.status !== 'cancelled' ? null : job.cancelledBy === 'worker' ? t.youCancelled : job.cancelledBy === 'client' ? t.clientCancelled : null;
  return (
    <Screen onRefresh={onRefresh} refreshing={refreshing}>
      <Card>
        <Text variant="title" role="header">{fill(en.openJobs.rowLabel, { number: Number(job.number), title: job.title })}</Text>
        {badge ? <Badge label={badge.label} tone={badge.tone} /> : null}
        {cancelledLine ? <Text>{cancelledLine}</Text> : null}
        {error ? <Text tone="danger" role="alert">{error}</Text> : null}
        <Text muted>{fill(t.postedOn, { trade: job.trade.name, date: formatDate(job.createdAt) })}</Text>

        {bid?.status === 'accepted' ? (
          <RatingSection
            jobId={job.id}
            side="worker"
            status={job.status}
            myRating={job.myRating}
            otherRating={job.otherRating}
            ratingDueAt={job.ratingDueAt}
            otherName={job.clientFirstName?.trim() || clientFirst}
          />
        ) : null}

        <Section title={t.problem}>
          <Text>{job.description}</Text>
        </Section>

        <Section title={t.address}>
          <Text>{job.houseNumber ? `${job.street} ${job.houseNumber}` : job.street}</Text>
          {line ? <Text>{line}</Text> : null}
          <Text>{`${job.area.name}, ${job.area.parentName}`}</Text>
          {job.addressNote?.trim() ? <Text>{job.addressNote}</Text> : null}
        </Section>

        {job.client ? (
          <Section title={t.client}>
            <Text>{fill(t.clientName, { name: job.client.name })}</Text>
            <CallSection name={job.client.name} phone={job.client.phone} />
          </Section>
        ) : null}

        <Photos job={job} />

        {bid ? (
          <Section title={t.yourBid}>
            <Text>{arrivalLabel(bid.arrivalWindowStart, bid.arrivalWindowEnd)}</Text>
            <Text>{fill(en.bids.diagnosticAndRate, { fee: formatMoney(bid.diagnosticFee), rate: formatMoney(bid.hourlyRate) })}</Text>
            {bid.note?.trim() ? <Text muted>{bid.note}</Text> : null}
            <Badge label={bidStatusLabel({ status: bid.status, jobStatus: job.status })} tone={bidStatusTone({ status: bid.status, jobStatus: job.status })} />
          </Section>
        ) : null}
      </Card>
      {canBid ? <Button title={t.sendBid} onPress={() => router.push(bidRoute(job.id))} /> : null}
      {hired ? <Button title={t.finish} onPress={() => setFinishing(true)} loading={finishJob.isPending} disabled={cancelJob.isPending} /> : null}
      {hired ? (
        <Button variant="secondary" title={t.cancelJob} onPress={() => setAsking(true)} loading={cancelJob.isPending} disabled={finishJob.isPending} />
      ) : null}
      <ConfirmDialog
        visible={finishing}
        title={t.finishTitle}
        message={fill(t.finishBody, { name: clientFirst })}
        confirmLabel={t.finishConfirm}
        cancelLabel={t.finishCancel}
        onConfirm={() => void confirmFinish()}
        onCancel={() => setFinishing(false)}
      />
      <ConfirmDialog
        visible={asking}
        title={t.cancelTitle}
        message={fill(t.cancelBody, { name: clientFirst })}
        confirmLabel={t.cancelConfirm}
        cancelLabel={t.cancelKeep}
        onConfirm={() => void confirmCancel()}
        onCancel={() => setAsking(false)}
      />
      <Button variant="secondary" title={t.back} onPress={() => (router.canGoBack() ? router.back() : router.replace(HOME))} />
    </Screen>
  );
}

/** US-0080/0081: the worker's view of one job, reached from Open jobs, My bids and the bid form. */
export function WorkerJobScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const jobId = typeof id === 'string' ? id : undefined;
  const job = useWorkerJob(jobId);
  const client = job.data !== undefined && isClientShape(job.data);
  const notWorker = isNotWorker(job.error);
  const pending = isNotApproved(job.error);

  useEffect(() => {
    if (client && jobId) router.replace(requestRoute(jobId));
    else if (notWorker) router.replace(HOME);
  }, [client, notWorker, jobId, router]);
  useEffect(() => {
    if (pending) void queryClient.invalidateQueries({ queryKey: meKey(session?.user?.id) });
  }, [pending, queryClient, session?.user?.id]);

  if (job.isPending || client || notWorker) return <LoadingScreen label={t.loading} />;
  if (job.isError || !job.data) {
    const missing = isJobNotFound(job.error);
    return (
      <Screen>
        <Card>
          {pending ? <Banner message={en.home.pendingApproval} /> : <Text role="alert">{missing ? t.notFound : t.error}</Text>}
          {missing || pending ? null : <Button title={t.retry} onPress={() => void job.refetch()} loading={job.isFetching} />}
          <Button variant="secondary" title={t.back} onPress={() => router.replace(HOME)} />
        </Card>
      </Screen>
    );
  }
  return <JobPage job={job.data} onRefresh={() => void job.refetch()} refreshing={job.isRefetching} />;
}
