import { useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { jobRoute } from '@/features/jobs/routes';
import { arrivalLabel, fill, formatMoney } from '@/features/requests/requestUtils';
import { en } from '@/i18n/en';
import { Badge, Banner, Button, Card, ConfirmDialog, LoadingScreen, Text, useTheme } from '@/ui';
import { bidStatusLabel, bidStatusTone, canWithdraw } from './bidUtils';
import { useMyBids, type MyBid } from './useMyBids';
import { useWithdrawBid } from './useWithdrawBid';

const t = en.bids;

function Row({ bid, onWithdraw, busy }: { bid: MyBid; onWithdraw: (bid: MyBid) => void; busy: boolean }) {
  const { spacing } = useTheme();
  const router = useRouter();
  const title = fill(en.openJobs.rowLabel, { number: Number(bid.jobNumber), title: bid.jobTitle });
  return (
    <Card>
      <Text variant="heading">{title}</Text>
      <Text muted>{`${bid.jobTrade.name} · ${bid.jobArea.name}, ${bid.jobArea.parentName}`}</Text>
      <Text>{bid.jobStreet}</Text>
      <Text>{arrivalLabel(bid.arrivalWindowStart, bid.arrivalWindowEnd)}</Text>
      <Text>{fill(t.diagnosticAndRate, { fee: formatMoney(bid.diagnosticFee), rate: formatMoney(bid.hourlyRate) })}</Text>
      {bid.note ? <Text muted>{bid.note}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md }}>
        <Badge label={bidStatusLabel(bid)} tone={bidStatusTone(bid)} />
      </View>
      <Button
        variant="secondary"
        title={t.openJob}
        accessibilityLabel={fill(t.openJobLabel, { title })}
        onPress={() => router.push(jobRoute(bid.jobId))}
      />
      {canWithdraw(bid) ? (
        <Button
          variant="secondary"
          title={t.withdraw}
          accessibilityLabel={fill(t.withdrawLabel, { title })}
          onPress={() => onWithdraw(bid)}
          loading={busy}
        />
      ) : null}
    </Card>
  );
}

/** US-0075/0076: every bid the worker sent, newest first, with Withdraw on active bids of open jobs. */
export function MyBids() {
  const { spacing } = useTheme();
  const list = useMyBids();
  const withdraw = useWithdrawBid();
  const [asking, setAsking] = useState<MyBid | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const bids = list.data?.pages.flatMap((p) => p.items) ?? [];
  const loadMoreFailed = list.isFetchNextPageError;

  const confirm = async () => {
    const bid = asking;
    setAsking(null);
    if (!bid) return;
    setNotice(null);
    try {
      await withdraw.mutateAsync(bid.id);
      setNotice({ text: t.withdrawn, error: false });
    } catch (e) {
      const gone = e instanceof ApiError && e.status === 409;
      setNotice({ text: gone ? t.withdrawGone : t.error, error: true });
    }
  };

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
  } else if (bids.length === 0) {
    body = <Card><Text>{t.empty}</Text></Card>;
  } else {
    body = (
      <View style={{ gap: spacing.md }}>
        {bids.map((b) => (
          <Row key={b.id} bid={b} onWithdraw={setAsking} busy={withdraw.isPending && withdraw.variables === b.id} />
        ))}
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
      <Text variant="heading" role="header">{t.myBids}</Text>
      {notice ? (notice.error ? <Text tone="danger" role="alert">{notice.text}</Text> : <Banner message={notice.text} />) : null}
      {body}
      <ConfirmDialog
        visible={asking !== null}
        title={t.withdrawTitle}
        message={t.withdrawBody}
        confirmLabel={t.withdrawConfirm}
        cancelLabel={t.withdrawKeep}
        onConfirm={() => void confirm()}
        onCancel={() => setAsking(null)}
      />
    </View>
  );
}
