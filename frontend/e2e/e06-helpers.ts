import { type Browser, type BrowserContext, type Page } from '@playwright/test';
import { api } from './e04-helpers';
import { ANA, CUBURA, JELENA, MARKO, NIKOLA, STEFAN, expect, home, insertBid5, insertJob5, sql, type Bid5, type Job5 } from './e05-helpers';

export * from './e05-helpers';
export { api };
export { API } from './e03-helpers';

/** Shared helpers for the E06 specs (hire, worker job page, call buttons). Not a spec file. */

export const T6 = 'QA e06';
export const ADMIN = '+381600000999';

/** Fixed instants (never time-of-day dependent): 11:00-13:00 UTC and a 24 hour window that always spans two local dates. */
export const W1 = { start: '2027-03-10T11:00:00Z', end: '2027-03-10T13:00:00Z' };
export const W2 = { start: '2027-03-10T10:00:00Z', end: '2027-03-11T10:00:00Z' };

export type J6 = { id: string; number: number };

/** Deletes every job titled "QA e06 <prefix>%" with its bids, ratings, photos. One statement. */
export function cleanup6(prefix = ''): void {
  sql(
    `with j as (select id from app.jobs where title like 'QA e06 ${prefix}%'), ` +
      `r as (delete from app.ratings where job_id in (select id from j)), ` +
      `p as (delete from app.job_photos where job_id in (select id from j)), ` +
      `u as (update app.jobs set accepted_bid_id = null where id in (select id from j)), ` +
      `b as (delete from app.bids where job_id in (select id from j)) ` +
      `delete from app.jobs where id in (select id from j)`,
  );
}

/** Appliance repair job in Cubura (Jelena and Nikola match it), every address field filled. */
export function job6(title: string, o: Omit<Job5, 'title'> = {}): J6 {
  return insertJob5({ title: `${T6} ${title}`, trade: 'Appliance repair', areaId: CUBURA, street: 'Njegoševa', ...o });
}

export function bid6(jobId: string, worker: string, o: Bid5 = {}): string {
  return insertBid5(jobId, worker, { start: W1.start, end: W1.end, ...o });
}

/** Marks the bid Accepted, every other Active bid Rejected, the job Assigned/Done with that accepted bid. One statement. */
export function hire6(jobId: string, bidId: string, status: 'Assigned' | 'Done' = 'Assigned') {
  return sql(
    `with o as (update app.bids set status = 'Rejected' where job_id = '${jobId}' and id <> '${bidId}' and status = 'Active'), ` +
      `b as (update app.bids set status = 'Accepted' where id = '${bidId}' returning id) ` +
      `update app.jobs set accepted_bid_id = (select id from b), status = '${status}', finished_at = ${status === 'Done' ? 'now()' : 'null'} where id = '${jobId}' returning id`,
  );
}

export const withdrawBid6 = (bidId: string) => sql(`update app.bids set status = 'Withdrawn' where id = '${bidId}' returning id`);
export const jobRow = (jobId: string) =>
  sql(`select status, accepted_bid_id from app.jobs where id = '${jobId}'`)[0] as { status: string; accepted_bid_id: string | null };
export const bidStatuses = (jobId: string) =>
  Object.fromEntries(sql(`select b.id, b.status from app.bids b where b.job_id = '${jobId}'`).map((r) => [r.id as string, r.status as string]));

/** A second, isolated browser context signed in as `phone` on /home. */
export async function userContext(browser: Browser, phone: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:8081' });
  const page = await ctx.newPage();
  await home(page, phone);
  return { ctx, page };
}

export async function openRequest(page: Page, jobId: string, heading?: string) {
  await page.goto(`/requests/${jobId}`);
  await expect(page.getByRole('heading', { name: heading ?? /^Request #\d+$/ }).filter({ visible: true })).toBeVisible();
}

export async function openJobPage(page: Page, jobId: string, heading?: string | RegExp) {
  await page.goto(`/jobs/${jobId}`);
  await expect(page.getByRole('heading', { name: heading ?? /^#\d+ / }).filter({ visible: true }).first()).toBeVisible();
}

export const hireButton = (page: Page, first: string) => page.getByRole('button', { name: new RegExp(`^Hire ${first}`) }).filter({ visible: true });
export const dialog = (page: Page, first: string) => page.getByRole('alertdialog', { name: `Hire ${first}?` });
export const confirmHire = (page: Page) => page.getByRole('button', { name: 'Hire', exact: true }).filter({ visible: true });
export const notNow = (page: Page) => page.getByRole('button', { name: 'Not now', exact: true }).filter({ visible: true });
export const text = (page: Page, t: string | RegExp, exact = true) => page.getByText(t, { exact }).filter({ visible: true });
/** Web: "Call <name>" is a real tel: link (BUG-0100 fix commit), role link, same accessible name. */
export const callButton = (page: Page, first: string) => page.getByRole('link', { name: new RegExp(`^Call ${first}`) }).filter({ visible: true });

/** Records every POST .../hire (body and count) and lets the real API answer. */
export async function watchHire(page: Page) {
  const calls: { url: string; body: string | null }[] = [];
  await page.route('**/api/jobs/*/hire', (route) => {
    if (route.request().method() === 'POST') calls.push({ url: route.request().url(), body: route.request().postData() });
    return route.fallback();
  });
  return calls;
}

/** The raw text of the next GET /api/jobs/<id> answer. Call before the navigation, await after. */
export function nextJobJson(page: Page, jobId: string): Promise<{ status: number; text: string; json: Record<string, any> }> {
  return page
    .waitForResponse((r) => new RegExp(`/api/jobs/${jobId}$`).test(r.url()) && r.request().method() === 'GET')
    .then(async (r) => {
      const t = await r.text();
      return { status: r.status(), text: t, json: JSON.parse(t) };
    });
}

export const SECRET_KEYS = ['houseNumber', 'entrance', 'floor', 'apartment', 'addressNote', 'client', 'clientId', 'clientName', 'clientPhone', 'phone'];

export { ANA, CUBURA, JELENA, MARKO, NIKOLA, STEFAN };
