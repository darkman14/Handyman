import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Controller, useForm, type FieldErrors } from 'react-hook-form';
import { TextInput, View } from 'react-native';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { meKey, useMe } from '@/features/me/useMe';
import { jobRoute } from '@/features/jobs/routes';
import { isClientShape, isJobNotFound, isNotApproved, useWorkerJob, type WorkerJob } from '@/features/jobs/useWorkerJob';
import { useReloadOpenJobs } from '@/features/openJobs/useOpenJobs';
import { serverFieldErrors } from '@/features/profile/profileUtils';
import { fill, formatDate } from '@/features/requests/requestUtils';
import { HOME } from '@/features/requests/routes';
import { en } from '@/i18n/en';
import { Button, Card, LoadingScreen, Screen, Text, TextField, useTheme } from '@/ui';
import { parseLocal } from './bidUtils';
import { bidSentRoute } from './routes';
import { useSendBid } from './useSendBid';

const f = en.bids.form;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** All checks live in one superRefine so every message shows at once (zod skips object-level refinements when a field fails). */
const checkAmount = (ctx: z.RefinementCtx, path: string, value: string, required: string, range: string, min: number) => {
  const v = value.trim();
  if (!v) ctx.addIssue({ code: 'custom', path: [path], message: required });
  else if (!/^\d+$/.test(v) || Number(v) < min || Number(v) > 100_000) ctx.addIssue({ code: 'custom', path: [path], message: range });
};

const schema = z
  .object({
    fromDate: z.string(),
    fromTime: z.string(),
    toDate: z.string(),
    toTime: z.string(),
    diagnosticFee: z.string(),
    hourlyRate: z.string(),
    note: z.string().trim().max(500, f.noteMax),
  })
  .superRefine((v, ctx) => {
    checkAmount(ctx, 'diagnosticFee', v.diagnosticFee, f.feeRequired, f.feeRange, 0);
    checkAmount(ctx, 'hourlyRate', v.hourlyRate, f.rateRequired, f.rateRange, 1);
    const start = parseLocal(v.fromDate, v.fromTime);
    const end = parseLocal(v.toDate, v.toTime);
    const startDateOk = parseLocal(v.fromDate, '00:00') !== null;
    const endDateOk = parseLocal(v.toDate, '00:00') !== null;
    if (!startDateOk) ctx.addIssue({ code: 'custom', path: ['fromDate'], message: f.fromDateError });
    else if (!start) ctx.addIssue({ code: 'custom', path: ['fromTime'], message: f.fromTimeError });
    if (!endDateOk) ctx.addIssue({ code: 'custom', path: ['toDate'], message: f.toDateError });
    else if (!end) ctx.addIssue({ code: 'custom', path: ['toTime'], message: f.toTimeError });
    if (!start || !end) return;
    const now = Date.now();
    if (end <= start) ctx.addIssue({ code: 'custom', path: ['toTime'], message: f.endAfterStart });
    else if (end.getTime() - start.getTime() > 12 * 60 * MINUTE) ctx.addIssue({ code: 'custom', path: ['toTime'], message: f.windowLong });
    if (start.getTime() < now - MINUTE) ctx.addIssue({ code: 'custom', path: ['fromTime'], message: f.startPast });
    else if (start.getTime() > now + 30 * DAY) ctx.addIssue({ code: 'custom', path: ['fromTime'], message: f.startFar });
  });
type Values = z.input<typeof schema>;
type Field = keyof Values;

const FIELDS = ['arrivalWindowStart', 'arrivalWindowEnd', 'diagnosticFee', 'hourlyRate', 'note'] as const;
const FOCUS_ORDER = ['fromDate', 'fromTime', 'toDate', 'toTime', 'diagnosticFee', 'hourlyRate', 'note'] as const;

type FormJob = Pick<WorkerJob, 'id' | 'number' | 'title' | 'description' | 'trade' | 'area' | 'street' | 'createdAt'>;

function JobSummary({ job }: { job: FormJob }) {
  return (
    <>
      <Text variant="heading" role="header">{fill(en.openJobs.rowLabel, { number: Number(job.number), title: job.title })}</Text>
      <Text>{job.description}</Text>
      <Text muted>{`${job.trade.name} · ${job.area.name}, ${job.area.parentName}`}</Text>
      <Text>{job.street}</Text>
      <Text muted>{formatDate(job.createdAt)}</Text>
    </>
  );
}

function BidForm({ job }: { job: FormJob }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const send = useSendBid(job.id);
  const reloadOpen = useReloadOpenJobs();
  const { spacing } = useTheme();
  const [formError, setFormError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const submitting = useRef(false);
  const toEdited = useRef(false);
  const inputs = useRef<Partial<Record<Field, ComponentRef<typeof TextInput> | null>>>({});

  const { control, handleSubmit, setError, setValue, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { fromDate: '', fromTime: '', toDate: '', toTime: '', diagnosticFee: '', hourlyRate: '', note: '' },
  });
  const busy = formState.isSubmitting || send.isPending;

  const onInvalid = (errors: FieldErrors<Values>) => {
    const first = FOCUS_ORDER.find((k) => errors[k]);
    if (first) inputs.current[first]?.focus();
  };

  const onFailed = (error: unknown) => {
    if (error instanceof ApiError) {
      const { status, code } = error;
      if (status === 409 && code === 'rating_pending') return setFormError(f.ratingPending);
      if (status === 409 && code === 'already_bid') return setFormError(f.alreadyBid);
      if (status === 409 && code === 'job_not_open') {
        void reloadOpen();
        return setFormError(f.jobNotOpen);
      }
      if (status === 404 && code === 'job_not_found') return setNotFound(true);
      if (status === 403 && code === 'worker_not_approved') {
        void queryClient.invalidateQueries({ queryKey: meKey(session?.user?.id) });
        return setFormError(en.home.pendingApproval);
      }
      if (status === 403 && code === 'not_allowed') return setFormError(f.notAllowed);
      if (status === 404 && code === 'profile_missing') {
        void queryClient.invalidateQueries({ queryKey: meKey(session?.user?.id) });
        return setFormError(f.profileMissing);
      }
      const bad = serverFieldErrors(error, FIELDS);
      if (bad.length) {
        const messages: Record<(typeof FIELDS)[number], [Field, string]> = {
          arrivalWindowStart: ['fromDate', f.serverStart],
          arrivalWindowEnd: ['toDate', f.serverEnd],
          diagnosticFee: ['diagnosticFee', f.feeRange],
          hourlyRate: ['hourlyRate', f.rateRange],
          note: ['note', f.noteMax],
        };
        bad.forEach((k) => setError(messages[k][0], { message: messages[k][1] }));
        return onInvalid(Object.fromEntries(bad.map((k) => [messages[k][0], {}])) as FieldErrors<Values>);
      }
    }
    setFormError(f.saveError);
  };

  const onValid = async (v: Values) => {
    if (submitting.current) return;
    submitting.current = true;
    setFormError(null);
    try {
      await send.mutateAsync({
        arrivalWindowStart: (parseLocal(v.fromDate, v.fromTime) as Date).toISOString(),
        arrivalWindowEnd: (parseLocal(v.toDate, v.toTime) as Date).toISOString(),
        diagnosticFee: Number(v.diagnosticFee),
        hourlyRate: Number(v.hourlyRate),
        note: v.note.trim() || null,
      });
    } catch (error) {
      onFailed(error);
      submitting.current = false;
      return;
    }
    router.replace(bidSentRoute());
  };

  const submit = () => void handleSubmit(onValid, onInvalid)();
  const field = (name: Field, label: string, extra: Partial<React.ComponentProps<typeof TextField>> = {}, onChange?: (text: string) => void) => (
    <Controller
      control={control}
      name={name}
      render={({ field: c, fieldState }) => (
        <TextField
          label={label}
          value={c.value}
          onChangeText={(text) => { c.onChange(text); onChange?.(text); }}
          onBlur={c.onBlur}
          inputRef={(r) => { inputs.current[name] = r; }}
          editable={!busy}
          error={fieldState.error?.message}
          {...extra}
        />
      )}
    />
  );
  const next = { returnKeyType: 'next' as const, onSubmitEditing: submit };
  const numeric = { keyboardType: 'number-pad' as const, ...next };

  if (notFound) {
    return (
      <Screen>
        <Card>
          <Text role="alert">{f.jobNotFound}</Text>
          <Button title={f.back} onPress={() => { void reloadOpen(); router.replace(HOME); }} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Card>
        <Text variant="title" role="header">{f.title}</Text>
        <JobSummary job={job} />

        <Text variant="heading" role="header">{f.windowHeading}</Text>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1 }}>
            {field('fromDate', f.fromDate, { placeholder: f.dateHint, autoCapitalize: 'none', ...next }, (text) => {
              if (!toEdited.current) setValue('toDate', text);
            })}
          </View>
          <View style={{ flex: 1 }}>{field('fromTime', f.fromTime, { placeholder: f.timeHint, autoCapitalize: 'none', ...next })}</View>
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1 }}>
            {field('toDate', f.toDate, { placeholder: f.dateHint, autoCapitalize: 'none', ...next }, () => { toEdited.current = true; })}
          </View>
          <View style={{ flex: 1 }}>{field('toTime', f.toTime, { placeholder: f.timeHint, autoCapitalize: 'none', ...next })}</View>
        </View>

        <Text variant="heading" role="header">{f.priceHeading}</Text>
        {field('diagnosticFee', f.diagnosticFee, numeric)}
        {field('hourlyRate', f.hourlyRate, numeric)}
        {field('note', f.note, { multiline: true })}

        {formError ? <Text tone="danger" role="alert">{formError}</Text> : null}
        <View style={{ gap: spacing.sm }}>
          <Button title={f.submit} onPress={submit} loading={busy} />
          <Button variant="secondary" title={f.cancel} onPress={() => router.replace(HOME)} disabled={busy} />
        </View>
      </Card>
    </Screen>
  );
}

/** US-0072: the bid form. The job loads from its URL (US-0080), so a reload of the route works; a job that is not open or already has a bid goes to the job page. */
export function BidFormScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const jobId = typeof id === 'string' ? id : undefined;
  const me = useMe();
  const job = useWorkerJob(jobId);
  const { status, session } = useAuth();
  const notWorker = !!me.data && me.data.role !== 'worker';
  const pending = isNotApproved(job.error);
  const data = job.data && !isClientShape(job.data) ? job.data : undefined;
  const toJobPage = !!data && (data.status !== 'open' || !!data.myBid);
  const leave = status === 'signedIn' && (notWorker || pending || toJobPage || (job.data !== undefined && !data));
  useEffect(() => {
    if (!leave || !jobId) return;
    if (pending) void queryClient.invalidateQueries({ queryKey: meKey(session?.user?.id) });
    router.replace(toJobPage ? jobRoute(jobId) : HOME);
  }, [leave, toJobPage, pending, jobId, router, queryClient, session?.user?.id]);

  if (isJobNotFound(job.error)) {
    return (
      <Screen>
        <Card>
          <Text role="alert">{f.jobNotFound}</Text>
          <Button title={f.back} onPress={() => router.replace(HOME)} />
        </Card>
      </Screen>
    );
  }
  if (job.isError && !leave) {
    return (
      <Screen>
        <Card>
          <Text role="alert">{f.saveError}</Text>
          <Button title={en.bids.retry} onPress={() => void job.refetch()} loading={job.isFetching} />
          <Button variant="secondary" title={f.back} onPress={() => router.replace(HOME)} />
        </Card>
      </Screen>
    );
  }
  if (leave || me.isPending || !data) return <LoadingScreen label={f.loading} />;
  return <BidForm job={data} />;
}
