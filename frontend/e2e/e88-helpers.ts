import { randomUUID } from 'node:crypto';
import { type Browser, type BrowserContext, type Page, type Route } from '@playwright/test';
import { ANA, CUBURA, JELENA, MARKO, NIKOLA, STEFAN, expect, home, sql } from './e06-helpers';
import { CORS } from './e03-helpers';

export * from './e06-helpers';

/** Shared helpers for the E07 rating specs (US-0088, US-0090). Not a spec file. */

export const P88 = 'QA e88';
export const MILAN = '+381600000202';
export const PETAR = '+381600000204';
export const ERR = 'Something went wrong. Try again.';
export const SENT = 'Rating sent';
export const BEZANIJSKA = (() => sql(`select id from app.areas where name = 'Bežanijska kosa'`)[0].id as number)();
const RATED = [ANA, NIKOLA, JELENA, STEFAN, MARKO, MILAN, PETAR];

const uid = (phone: string) => `(select id from app.users where phone = '${phone}')`;
const q = (v: string) => `'${v.replace(/'/g, "''").replace(/"/g, '')}'`;

export type Fixture = { id: string; number: number; title: string };
export type Seeded = { by: 'client' | 'worker'; stars: number; comment?: string };

/**
 * One job with its bids in ONE statement (the CLI is slow). The hired worker's bid is Accepted, rejected bidders get a Rejected bid.
 * `ratings` are inserted straight into app.ratings (no averages move); use status Closed for a job both sides rated this way.
 */
export function mkJob(
  key: string,
  o: {
    client?: string;
    hired?: string;
    rejected?: string[];
    status?: 'Assigned' | 'Done' | 'Closed' | 'Open';
    ratings?: Seeded[];
    trade?: string;
    areaId?: number;
    street?: string;
    /** Full title; default is `QA e88 <key>`. */
    title?: string;
  } = {},
): Fixture {
  const client = o.client ?? ANA;
  const hired = o.hired ?? NIKOLA;
  const status = o.status ?? 'Done';
  const title = o.title ?? `${P88} ${key}`;
  const jid = randomUUID();
  const bid = randomUUID();
  const done = status === 'Done' || status === 'Closed';
  const parts: string[] = [
    `j as (insert into app.jobs (id, client_id, trade_id, title, description, area_id, street, house_number, entrance, floor, apartment, address_note, status, accepted_bid_id, finished_at, closed_at, created_at) ` +
      `select '${jid}', ${uid(client)}, (select id from app.trades where name = '${o.trade ?? 'Appliance repair'}'), ${q(title)}, 'The dishwasher does not drain.', ${o.areaId ?? CUBURA}, ${q(o.street ?? 'Njegoševa')}, '15', 'B', '3', '12', 'Ring twice', ` +
      `'${status}', ${status === 'Open' ? 'null' : `'${bid}'`}, ${done ? 'now()' : 'null'}, ${status === 'Closed' ? 'now()' : 'null'}, now() returning id, number)`,
  ];
  const bidSql = (id: string, worker: string, st: string, n: number) =>
    `insert into app.bids (id, job_id, worker_id, arrival_window_start, arrival_window_end, diagnostic_fee, hourly_rate, note, status, created_at) ` +
    `select '${id}', '${jid}', ${uid(worker)}, '${new Date(Date.now() + 2 * 86_400_000).toISOString()}', '${new Date(Date.now() + 2 * 86_400_000 + 7_200_000).toISOString()}', 1500, 2500, 'I bring spare parts.', '${st}', now() - interval '${n} minutes'`;
  if (status !== 'Open') parts.push(`b0 as (${bidSql(bid, hired, 'Accepted', 5)})`);
  (o.rejected ?? []).forEach((w, i) => parts.push(`b${i + 1} as (${bidSql(randomUUID(), w, 'Rejected', 6 + i)})`));
  (o.ratings ?? []).forEach((r, i) => {
    const rater = r.by === 'client' ? client : hired;
    const ratee = r.by === 'client' ? hired : client;
    parts.push(
      `r${i} as (insert into app.ratings (id, job_id, rater_id, ratee_id, stars, comment, created_at) select gen_random_uuid(), '${jid}', ${uid(rater)}, ${uid(ratee)}, ${r.stars}, ${r.comment ? q(r.comment) : 'null'}, now())`,
    );
  });
  const rows = sql(`with ${parts.join(', ')} select number from j`);
  return { id: jid, number: Number(rows[0].number), title };
}

/** Deletes every "QA e88" job with its bids, ratings, photos. One statement. */
export function cleanup88(): void {
  sql(
    `with j as (select id from app.jobs where title like '${P88}%'), ` +
      `r as (delete from app.ratings where job_id in (select id from j)), ` +
      `p as (delete from app.job_photos where job_id in (select id from j)), ` +
      `u as (update app.jobs set accepted_bid_id = null where id in (select id from j)), ` +
      `b as (delete from app.bids where job_id in (select id from j)) ` +
      `delete from app.jobs where id in (select id from j)`,
  );
}

export type Avg = Record<string, { sum: number; count: number }>;
export function snapshotAverages(): Avg {
  const rows = sql(`select phone, rating_sum, rating_count from app.users where phone in (${RATED.map((p) => `'${p}'`).join(',')})`);
  return Object.fromEntries(rows.map((r) => [String(r.phone), { sum: Number(r.rating_sum), count: Number(r.rating_count) }]));
}
export function restoreAverages(a: Avg): void {
  for (const [phone, v] of Object.entries(a)) sql(`update app.users set rating_sum = ${v.sum}, rating_count = ${v.count} where phone = '${phone}' returning id`);
}
export const ratingRows = (jobId: string) =>
  sql(`select r.stars, r.comment, r.is_automatic, u.phone as rater from app.ratings r join app.users u on u.id = r.rater_id where r.job_id = '${jobId}' order by r.created_at`) as {
    stars: number;
    comment: string | null;
    is_automatic: boolean;
    rater: string;
  }[];
export const status88 = (jobId: string) => String(sql(`select status from app.jobs where id = '${jobId}'`)[0].status);
export const leftovers = () => Number(sql(`select count(*) c from app.jobs where title like '${P88}%'`)[0].c);

// ---------------------------------------------------------------- page helpers

export const visible = (l: ReturnType<Page['getByRole']>) => l.filter({ visible: true });
export const txt = (page: Page, t: string | RegExp, exact = true) => page.getByText(t, { exact }).filter({ visible: true });
export const starRadio = (page: Page, n: number) => page.getByRole('radio', { name: n === 1 ? '1 star' : `${n} stars`, exact: true }).filter({ visible: true });
export const starGroup = (page: Page) => page.getByRole('radiogroup').filter({ visible: true });
export const commentBox = (page: Page) => page.getByRole('textbox', { name: 'Comment (optional)', exact: true }).filter({ visible: true });
export const submitBtn = (page: Page) => page.getByRole('button', { name: 'Submit rating', exact: true }).filter({ visible: true });
export const rateHeading = (page: Page, name: string) => page.getByRole('heading', { name: `Rate ${name}`, exact: true }).filter({ visible: true });
export const heading88 = (page: Page, name: string | RegExp) => page.getByRole('heading', { name, exact: typeof name === 'string' }).filter({ visible: true });
export const readStars = (page: Page, n: number) => page.getByLabel(`Rating ${n} of 5`, { exact: true }).filter({ visible: true });

export async function openClient(page: Page, id: string) {
  await page.goto(`/requests/${id}`);
  await expect(page.getByRole('heading', { name: /^Request #\d+$/ }).filter({ visible: true })).toBeVisible();
}
export async function openWorker(page: Page, f: Fixture) {
  await page.goto(`/jobs/${f.id}`);
  await expect(page.getByRole('heading', { name: `#${f.number} ${f.title}` }).filter({ visible: true })).toBeVisible();
}

export async function pick(page: Page, stars: number, comment?: string) {
  await starRadio(page, stars).click();
  if (comment !== undefined) await commentBox(page).fill(comment);
}

/** Records every POST .../rating (body, count) and lets the real API answer. */
export async function watchRating(page: Page) {
  const calls: { url: string; body: string | null }[] = [];
  await page.route('**/api/jobs/*/rating', (route) => {
    if (route.request().method() === 'POST') calls.push({ url: route.request().url(), body: route.request().postData() });
    return route.fallback();
  });
  return calls;
}

export const problem = (route: Route, status: number, code?: string) =>
  route.fulfill({ status, headers: CORS, contentType: 'application/problem+json', body: JSON.stringify({ status, ...(code ? { code } : {}) }) });

/** Submits and returns the real answer (status + raw text + json). */
export async function submit(page: Page) {
  const answer = page.waitForResponse((r) => /\/api\/jobs\/[0-9a-f-]+\/rating$/.test(r.url()) && r.request().method() === 'POST');
  await submitBtn(page).click();
  const r = await answer;
  const text = await r.text();
  return { status: r.status(), text, json: JSON.parse(text) as Record<string, any> };
}

export async function ctxFor(browser: Browser, phone: string, o: { viewport?: { width: number; height: number }; colorScheme?: 'dark' | 'light' } = {}): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:8081', ...o });
  const page = await ctx.newPage();
  await home(page, phone);
  return { ctx, page };
}

/** Every key at any depth. */
export const keysDeep = (o: unknown, acc: string[] = []): string[] => {
  if (Array.isArray(o)) o.forEach((v) => keysDeep(v, acc));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) (acc.push(k), keysDeep(v, acc));
  return acc;
};

export { ANA, CUBURA, JELENA, MARKO, NIKOLA, STEFAN, expect, home, sql };
