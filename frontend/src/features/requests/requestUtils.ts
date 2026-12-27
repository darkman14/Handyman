import type { components } from '@/api/schema';
import { en } from '@/i18n/en';

export type ClientJob = components['schemas']['ClientJobResponse'];
export type ClientBid = components['schemas']['ClientBidResponse'];

export const fill = (template: string, vars: Record<string, string | number>) =>
  Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), template);

export const statusLabel = (status: string): string =>
  (en.requests.status as Record<string, string>)[status] ?? status;

export const bidCountLabel = (count: number): string =>
  count === 0 ? en.requests.noBids : count === 1 ? en.requests.oneBid : fill(en.requests.manyBids, { count });

export const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export const formatMoney = (amount: number | string): string => Number(amount).toLocaleString();

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** "Arrives Tue 9 Dec, 09:00–12:00" in the device's time zone; both dates when the ends fall on different local days. */
export function arrivalLabel(startIso: string, endIso: string): string {
  const date = shortDate(startIso);
  if (new Date(startIso).toDateString() !== new Date(endIso).toDateString()) {
    return fill(en.requests.detail.arrivesTwoDays, { date, from: time(startIso), endDate: shortDate(endIso), to: time(endIso) });
  }
  return fill(en.requests.detail.arrives, { date, from: time(startIso), to: time(endIso) });
}

/** "3 hours ago" in the device locale. */
export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [unit, size] of steps) if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  return rtf.format(0, 'second');
}

/** The "Entrance 2, floor 3, apartment 12" line with only the parts that exist. */
export function floorLine(job: Pick<ClientJob, 'entrance' | 'floor' | 'apartment'>): string {
  const d = en.requests.detail;
  const parts = [
    job.entrance?.trim() && fill(d.entrance, { value: job.entrance.trim() }),
    job.floor?.trim() && fill(d.floor, { value: job.floor.trim() }),
    job.apartment?.trim() && fill(d.apartment, { value: job.apartment.trim() }),
  ].filter(Boolean) as string[];
  const line = parts.join(', ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** "Jelena Ilić" -> "Jelena". */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;
