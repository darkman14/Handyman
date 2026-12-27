import { type Page, type Route } from '@playwright/test';
import { CORS, areaIdByName, expect, sql } from './e03-helpers';

export { expect, sql };

/** Shared helpers for the E05 specs (open jobs, bids, My bids, withdraw). Not a spec file. */

export const MARKO = '+381600000101';
export const JELENA = '+381600000102';
export const NIKOLA = '+381600000103';
export const STEFAN = '+381600000104';
export const ANA = '+381600000201';
export const MILAN = '+381600000202';
export const IVANA = '+381600000203';
export const PETAR = '+381600000204';

export const BEZANIJSKA_KOSA = areaIdByName('Bežanijska kosa'); // Novi Beograd (Marko, Nikola)
export const CUBURA = areaIdByName('Čubura'); // Vracar (Nikola, Jelena, Stefan)
export const TITLE = 'QA e05';

const uid = (phone: string) => `(select id from app.users where phone = '${phone}')`;
const q = (v: string | null | undefined) => (v == null ? 'null' : `'${v.replace(/'/g, "''")}'`);

export type Job5 = {
  title: string;
  client?: string;
  trade?: string;
  areaId?: number;
  street?: string;
  status?: 'Open' | 'Assigned' | 'Done' | 'Closed' | 'Cancelled';
  createdAt?: string;
};

/** Inserts an Open electrical job in Bezanijska kosa by default; every address field is filled so privacy checks are real. */
export function insertJob5(j: Job5): { id: string; number: number } {
  const rows = sql(
    `insert into app.jobs (id, client_id, trade_id, title, description, area_id, street, house_number, entrance, floor, apartment, address_note, status, created_at) ` +
      `select gen_random_uuid(), ${uid(j.client ?? ANA)}, (select id from app.trades where name = '${j.trade ?? 'Electrical'}'), ${q(j.title)}, ` +
      `'The switch in the hall sparks when used.', ${j.areaId ?? BEZANIJSKA_KOSA}, ${q(j.street ?? 'Jurija Gagarina')}, '15', 'B', '3', '12', 'Ring twice', ` +
      `'${j.status ?? 'Open'}', ${j.createdAt ? q(j.createdAt) : 'now()'} returning id, number`,
  );
  return { id: rows[0].id as string, number: Number(rows[0].number) };
}

/** Inserts many jobs in one statement (titles "<prefix> n"); the n-th job is created n minutes before the base time, so n = 1 is the newest. */
export function insertManyJobs(count: number, prefix: string, o: { client?: string; trade?: string; areaId?: number } = {}): void {
  sql(
    `insert into app.jobs (id, client_id, trade_id, title, description, area_id, street, house_number, entrance, floor, apartment, address_note, status, created_at) ` +
      `select gen_random_uuid(), ${uid(o.client ?? ANA)}, (select id from app.trades where name = '${o.trade ?? 'Electrical'}'), '${prefix} ' || lpad(g::text, 2, '0'), ` +
      `'Generated job.', ${o.areaId ?? BEZANIJSKA_KOSA}, 'Jurija Gagarina', '15', 'B', '3', '12', 'Ring twice', 'Open', now() - (g || ' minutes')::interval ` +
      `from generate_series(1, ${count}) g returning id`,
  );
}

export type Bid5 = {
  status?: 'Active' | 'Accepted' | 'Rejected' | 'Withdrawn';
  note?: string | null;
  fee?: number;
  rate?: number;
  minutesAgo?: number;
  start?: string; // ISO UTC
  end?: string;
};

export function insertBid5(jobId: string, workerPhone: string, o: Bid5 = {}): string {
  const note = o.note === undefined ? 'I bring spare parts.' : o.note;
  const rows = sql(
    `insert into app.bids (id, job_id, worker_id, arrival_window_start, arrival_window_end, diagnostic_fee, hourly_rate, note, status, created_at) ` +
      `select gen_random_uuid(), '${jobId}', ${uid(workerPhone)}, ${o.start ? q(o.start) : "(date_trunc('day', now() at time zone 'utc') + interval '1 day 10 hours') at time zone 'utc'"}, ${o.end ? q(o.end) : "(date_trunc('day', now() at time zone 'utc') + interval '1 day 12 hours') at time zone 'utc'"}, ${o.fee ?? 1500}, ${o.rate ?? 2500}, ` +
      `${q(note)}, '${o.status ?? 'Active'}', now() - interval '${o.minutesAgo ?? 5} minutes' returning id`,
  );
  return rows[0].id as string;
}

/** Many bids for one worker on many (already inserted) jobs whose title starts with `prefix`: one statement, newest = lowest n. */
export function insertManyBids(workerPhone: string, prefix: string): void {
  sql(
    `insert into app.bids (id, job_id, worker_id, arrival_window_start, arrival_window_end, diagnostic_fee, hourly_rate, note, status, created_at) ` +
      `select gen_random_uuid(), j.id, ${uid(workerPhone)}, (date_trunc('day', now() at time zone 'utc') + interval '1 day 10 hours') at time zone 'utc', (date_trunc('day', now() at time zone 'utc') + interval '1 day 12 hours') at time zone 'utc', 1500, 2500, null, 'Active', j.created_at ` +
      `from app.jobs j where j.title like '${prefix} %' returning id`,
  );
}

/** Deletes every job whose title starts with "QA e05" (and its bids and ratings), whoever owns it. One statement. */
export function cleanup5(): void {
  sql(
    `with j as (select id from app.jobs where title like 'QA e05%'), ` +
      `r as (delete from app.ratings where job_id in (select id from j)), ` +
      `u as (update app.jobs set accepted_bid_id = null where id in (select id from j)), ` +
      `b as (delete from app.bids where job_id in (select id from j)) ` +
      `delete from app.jobs where id in (select id from j)`,
  );
}

export const bidCount = (jobId: string) => Number(sql(`select count(*) c from app.bids where job_id = '${jobId}'`)[0].c);
export const bidRows = (jobId: string) => sql(`select b.status, b.note, b.diagnostic_fee, b.hourly_rate, b.arrival_window_start, b.arrival_window_end from app.bids b where b.job_id = '${jobId}'`);
export const setStatus = (jobId: string, status: string) => sql(`update app.jobs set status = '${status}' where id = '${jobId}' returning id`);
export const setBlocked = (phone: string, blocked: boolean) =>
  sql(`update app.users set blocked_at = ${blocked ? 'now()' : 'null'} where phone = '${phone}' returning id`);

// ---------------------------------------------------------------- page helpers

export const ERROR = 'Something went wrong. Try again.';
export const home = async (page: Page, phone: string) => {
  const { signIn } = await import('./e03-helpers');
  await signIn(page, phone, /\/home$/);
};

export const sectionHeading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true }).filter({ visible: true });
/** Open jobs row (the card is a button named "Open job #n title"). */
export const openRow = (page: Page, title: string) => page.getByRole('button', { name: new RegExp(`^Open job #\\d+ ${title}`) }).filter({ visible: true }).filter({ hasText: ' · ' });
export const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true }).filter({ visible: true });
export const sendButton = (page: Page) => page.getByRole('button', { name: 'Send bid', exact: true }).filter({ visible: true });

export const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, headers: CORS, json: body });
export const failWith = (route: Route, status = 500, code?: string, extra: Record<string, unknown> = {}) =>
  route.fulfill({ status, headers: CORS, contentType: 'application/problem+json', body: JSON.stringify({ status, ...(code ? { code } : {}), ...extra }) });

/** Local date "YYYY-MM-DD" and time "HH:MM" `days` days and `hours` hours from now, in the browser's time zone (same as the test process). */
export function localParts(daysAhead: number, hour: number, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const p = (n: number) => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(hour)}:${p(minute)}` };
}

export type BidValues = { fromDate?: string; fromTime?: string; toDate?: string; toTime?: string; fee?: string; rate?: string; note?: string };

export async function fillBid(page: Page, v: BidValues) {
  if (v.fromDate !== undefined) await field(page, 'From date').fill(v.fromDate);
  if (v.fromTime !== undefined) await field(page, 'From time').fill(v.fromTime);
  if (v.toDate !== undefined) await field(page, 'To date').fill(v.toDate);
  if (v.toTime !== undefined) await field(page, 'To time').fill(v.toTime);
  if (v.fee !== undefined) await field(page, 'Diagnostic fee (RSD)').fill(v.fee);
  if (v.rate !== undefined) await field(page, 'Hourly rate (RSD)').fill(v.rate);
  if (v.note !== undefined) await field(page, 'Note (optional)').fill(v.note);
}

/** A valid bid for tomorrow 10:00-12:00 local time. */
export function validBid(over: BidValues = {}): BidValues {
  const t = localParts(1, 10).date;
  return { fromDate: t, fromTime: '10:00', toDate: t, toTime: '12:00', fee: '1500', rate: '2500', note: 'I bring spare switches', ...over };
}

export async function openBidForm(page: Page, title: string) {
  await openRow(page, title).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/);
  await page.getByRole('button', { name: 'Send bid', exact: true }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+\/bid$/);
  await expect(page.getByRole('heading', { name: 'Send a bid' })).toBeVisible();
}

/** Marks the bid Accepted and the job Assigned/Done with that accepted bid (one statement). */
export const hire = (jobId: string, bidId: string, status: 'Assigned' | 'Done' = 'Done') =>
  sql(
    `with b as (update app.bids set status = 'Accepted' where id = '${bidId}' returning id) ` +
      `update app.jobs set accepted_bid_id = (select id from b), status = '${status}', finished_at = ${status === 'Done' ? 'now()' : 'null'} where id = '${jobId}' returning id`,
  );
export const rate = (jobId: string, raterPhone: string, rateePhone: string, stars = 5) =>
  sql(
    `insert into app.ratings (id, job_id, rater_id, ratee_id, stars, created_at) select gen_random_uuid(), '${jobId}', ${uid(raterPhone)}, ${uid(rateePhone)}, ${stars}, now() returning id`,
  );
