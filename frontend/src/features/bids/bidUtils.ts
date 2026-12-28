import { en } from '@/i18n/en';
import type { MyBid } from './useMyBids';

const s = en.bids.status;

export function bidStatusLabel(bid: Pick<MyBid, 'status' | 'jobStatus'>): string {
  switch (bid.status) {
    case 'accepted': return bid.jobStatus === 'cancelled' ? s.cancelled : bid.jobStatus === 'done' ? s.finished : s.hired;
    case 'rejected': return s.rejected;
    case 'withdrawn': return s.withdrawn;
    default: return bid.jobStatus === 'cancelled' ? s.cancelled : s.waiting;
  }
}

export const bidStatusTone = (bid: Pick<MyBid, 'status' | 'jobStatus'>): 'neutral' | 'success' | 'warning' | 'danger' =>
  bid.status === 'accepted' && bid.jobStatus !== 'cancelled' ? 'success' : bid.status === 'rejected' || bid.jobStatus === 'cancelled' ? 'danger' : 'neutral';

/** Only an active bid on a job that is still open can be withdrawn. */
export const canWithdraw = (bid: Pick<MyBid, 'status' | 'jobStatus'>) => bid.status === 'active' && bid.jobStatus === 'open';

const pad = (n: number) => String(n).padStart(2, '0');

/** Device-local date "YYYY-MM-DD" and time "HH:MM" to a Date, or null when either is not a real date/time. */
export function parseLocal(date: string, time: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [y, mo, da, h, mi] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]), Number(t[2])];
  const out = new Date(y, mo - 1, da, h, mi, 0, 0);
  const real = out.getFullYear() === y && out.getMonth() === mo - 1 && out.getDate() === da && h < 24 && mi < 60;
  return real ? out : null;
}

export const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
