import { useRef, useState } from 'react';
import { View } from 'react-native';
import type { components } from '@/api/schema';
import { ApiError } from '@/api/client';
import { fill, formatDate } from '@/features/requests/requestUtils';
import { en } from '@/i18n/en';
import { Banner, Button, Stars, Text, TextField, useTheme } from '@/ui';
import { useRateJob } from './useRateJob';

const t = en.rating;
const MAX_COMMENT = 500;

type Rating = components['schemas']['RatingResponse'];
type Props = {
  jobId: string;
  side: 'client' | 'worker';
  status: string;
  myRating?: Rating | null;
  otherRating?: Rating | null;
  /** ISO UTC; present only while the job is done. */
  ratingDueAt?: string | null;
  /** First name of the other person; empty when unknown. */
  otherName: string;
};

function RatingView({ title, rating }: { title?: string; rating: Rating }) {
  const { spacing } = useTheme();
  const comment = rating.comment?.trim();
  return (
    <View style={{ gap: spacing.xs }}>
      {title ? <Text variant="label">{title}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Stars value={Number(rating.stars)} />
        {rating.isAutomatic ? <Text muted>{t.automatic}</Text> : null}
      </View>
      {comment ? <Text>{comment}</Text> : null}
    </View>
  );
}

function RateForm({ jobId, side, otherName, dueAt, onSent }: { jobId: string; side: 'client' | 'worker'; otherName: string; dueAt?: string; onSent: () => void }) {
  const { spacing } = useTheme();
  const rate = useRateJob(jobId, side);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [starsError, setStarsError] = useState<string | undefined>();
  const [commentError, setCommentError] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  const sending = useRef(false);

  const submit = async () => {
    if (sending.current) return;
    const trimmed = comment.trim();
    const sErr = stars < 1 ? t.starsError : undefined;
    const cErr = [...trimmed].length > MAX_COMMENT ? t.commentError : undefined;
    setStarsError(sErr);
    setCommentError(cErr);
    setFailed(false);
    if (sErr || cErr) return;
    sending.current = true;
    try {
      await rate.mutateAsync({ stars, comment: trimmed === '' ? null : trimmed });
      onSent();
    } catch (e) {
      // 409 already_rated: the hook reloads the job and the page then shows the first rating.
      if (!(e instanceof ApiError && e.status === 409)) setFailed(true);
    } finally {
      sending.current = false;
    }
  };

  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="heading" role="header">{fill(t.title, { name: otherName })}</Text>
      <Stars
        value={stars}
        invalid={!!starsError}
        disabled={rate.isPending}
        onChange={(n) => {
          setStars(n);
          setStarsError(undefined);
        }}
      />
      {starsError ? <Text tone="danger" role="alert">{starsError}</Text> : null}
      {dueAt ? <Text muted>{fill(t.dueNotice, { date: formatDate(dueAt) })}</Text> : null}
      <TextField
        label={t.comment}
        value={comment}
        onChangeText={(v) => {
          setComment(v);
          setCommentError(undefined);
        }}
        multiline
        editable={!rate.isPending}
        error={commentError}
      />
      {failed ? <Text tone="danger" role="alert">{t.error}</Text> : null}
      <Button title={t.submit} onPress={() => void submit()} loading={rate.isPending} />
    </View>
  );
}

/** US-0088/0090: the rating form while the job is Done and unrated, then my rating, then both ratings once Closed. */
export function RatingSection({ jobId, side, status, myRating, otherRating, otherName, ratingDueAt }: Props) {
  const dueAt = ratingDueAt || undefined;
  const { spacing } = useTheme();
  const [sent, setSent] = useState(false);
  const name = otherName || t.otherFallback;
  const banner = sent ? <Banner message={t.sent} /> : null;

  if (status === 'done' && !myRating) return <RateForm jobId={jobId} side={side} otherName={name} dueAt={dueAt} onSent={() => setSent(true)} />;
  if (!myRating) return null;
  if (otherRating) {
    return (
      <View style={{ gap: spacing.sm }}>
        {banner}
        <Text variant="heading" role="header">{t.ratings}</Text>
        <RatingView title={t.yours} rating={myRating} />
        <RatingView title={fill(t.theirs, { name })} rating={otherRating} />
      </View>
    );
  }
  return (
    <View style={{ gap: spacing.sm }}>
      {banner}
      <Text variant="heading" role="header">{t.yours}</Text>
      <RatingView rating={myRating} />
      {status === 'done' ? (
        <Text muted>{dueAt ? fill(t.waitingBy, { name, date: formatDate(dueAt) }) : fill(t.waiting, { name })}</Text>
      ) : null}
    </View>
  );
}
