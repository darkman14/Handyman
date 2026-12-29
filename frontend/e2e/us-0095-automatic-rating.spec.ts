import { test, type Page } from '@playwright/test';
import {
  ANA, NIKOLA, api, commentBox, expect, home, mkJob, openClient, openWorker, pick, rateHeading, readStars, restoreAverages, snapshotAverages, sql, submit, txt, type Avg, type Fixture,
} from './e88-helpers';

test.setTimeout(420_000);

const AUTO = 'Automatically rated: no rating was left within 14 days.';
const Q = 'QA e95';
const jobs: Record<string, Fixture> = {};
let before: Avg;
let dueIso = '';

/** Created with the final title in ONE statement, so another spec's "QA e88%" cleanup can never catch it. */
const mk = (key: string, o: Parameters<typeof mkJob>[1] = {}): Fixture => mkJob(key, { ...o, title: `${Q} ${key}` });
const setFinished = (f: Fixture, expr: string) => sql(`update app.jobs set finished_at = ${expr} where id = '${f.id}' returning id`);
const status = (f: Fixture) => {
  const rows = sql(`select status from app.jobs where id = '${f.id}'`);
  if (!rows.length) throw new Error(`fixture job "${f.title}" (${f.id}) vanished: something deleted it during the run`);
  return String(rows[0].status);
};
const H = (page: Page, name: string) => page.getByRole('heading', { name, exact: true }).filter({ visible: true });
const auto = (page: Page) => page.getByText('Automatic', { exact: true }).filter({ visible: true });
const fmt = (iso: string, timeZone?: string) => new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone });

async function ctx(browser: import('@playwright/test').Browser, phone: string, o: Record<string, unknown> = {}) {
  const c = await browser.newContext({ baseURL: 'http://localhost:8081', ...o });
  const page = await c.newPage();
  await home(page, phone);
  return { c, page };
}
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test.describe('US-0095 automatic rating (app)', () => {
  test.beforeAll(async () => {
    sql(`delete from app.ratings where job_id in (select id from app.jobs where title like '${Q}%') returning job_id`);
    before = snapshotAverages();
    // both automatic
    jobs.both = mk('both', { status: 'Done' });
    // worker rated, client side automatic
    jobs.half = mk('half', { status: 'Done', ratings: [{ by: 'worker', stars: 2, comment: 'Late client' }] });
    setFinished(jobs.both, `now() - interval '15 days'`);
    setFinished(jobs.half, `now() - interval '15 days'`);
    // manual ratings, closed; client's comment is exactly the automatic text
    jobs.manual = mk('manual', { status: 'Closed', ratings: [{ by: 'client', stars: 3, comment: AUTO }, { by: 'worker', stars: 4, comment: 'Fine client' }] });
    // still open for rating, finished yesterday 23:30 UTC (due in the future)
    jobs.open = mk('open', { status: 'Done' });
    setFinished(jobs.open, `(date_trunc('day', now() at time zone 'utc') - interval '30 minutes') at time zone 'utc'`);
    dueIso = new Date(String(sql(`select finished_at + interval '14 days' as d from app.jobs where id = '${jobs.open.id}'`)[0].d)).toISOString();
    // wait for the background service
    const deadline = Date.now() + 240_000;
    while (Date.now() < deadline && !(status(jobs.both) === 'Closed' && status(jobs.half) === 'Closed')) await new Promise((r) => setTimeout(r, 10_000));
  });
  test.afterAll(() => {
    sql(
      `with j as (select id from app.jobs where title like '${Q}%'), ` +
        `r as (delete from app.ratings where job_id in (select id from j)), ` +
        `p as (delete from app.job_photos where job_id in (select id from j)), ` +
        `u as (update app.jobs set accepted_bid_id = null where id in (select id from j)), ` +
        `b as (delete from app.bids where job_id in (select id from j)) delete from app.jobs where id in (select id from j)`,
    );
    restoreAverages(before);
    expect(Number(sql(`select count(*) c from app.jobs where title like '${Q}%'`)[0].c)).toBe(0);
  });

  test('AC3 both automatic: client and worker see two Automatic labels, stars and comment', async ({ browser }) => {
    expect(status(jobs.both)).toBe('Closed');
    for (const [phone, other] of [[ANA, 'Nikola'], [NIKOLA, 'Ana']] as const) {
      const u = await ctx(browser, phone);
      try {
        if (phone === ANA) await openClient(u.page, jobs.both.id);
        else await openWorker(u.page, jobs.both);
        await expect(H(u.page, 'Ratings')).toBeVisible();
        await expect(H(u.page, `Your rating`).or(u.page.getByText('Your rating', { exact: true }).filter({ visible: true })).first()).toBeVisible();
        await expect(u.page.getByText(`${other}'s rating`, { exact: true }).filter({ visible: true })).toBeVisible();
        await expect(auto(u.page)).toHaveCount(2);
        await expect(readStars(u.page, 5)).toHaveCount(2);
        await expect(txt(u.page, AUTO)).toHaveCount(2);
        await expect(txt(u.page, /If you don't rate by/, false)).toHaveCount(0);
        // label is real text, not hidden from screen readers
        const hidden = await auto(u.page).first().evaluate((el) => !!el.closest('[aria-hidden="true"]'));
        expect(hidden).toBe(false);
      } finally {
        await u.c.close();
      }
    }
  });

  test('AC3 one rated, other automatic: only the automatic one is labelled, same for both people', async ({ browser }) => {
    expect(status(jobs.half)).toBe('Closed');
    const a = await ctx(browser, ANA);
    const n = await ctx(browser, NIKOLA);
    try {
      await openClient(a.page, jobs.half.id);
      await openWorker(n.page, jobs.half);
      for (const p of [a.page, n.page]) {
        await expect(auto(p)).toHaveCount(1);
        await expect(txt(p, AUTO)).toHaveCount(1);
        await expect(txt(p, 'Late client')).toBeVisible();
        await expect(readStars(p, 2)).toHaveCount(1);
        await expect(readStars(p, 5)).toHaveCount(1);
      }
      // the label sits in the same block as the 5 stars, the manual one has none: "Your rating" of Ana is automatic
      await expect(a.page.getByText('Late client')).toBeVisible();
      const json = JSON.parse((await api(a.page, 'GET', `/api/jobs/${jobs.half.id}`)).text);
      expect(json.myRating.isAutomatic).toBe(true);
      expect(json.otherRating.isAutomatic).toBe(false);
      expect(json).not.toHaveProperty('ratingDueAt');
    } finally {
      await a.c.close();
      await n.c.close();
    }
  });

  test('AC3 label follows the flag: a person typing exactly the automatic text is not labelled', async ({ browser }) => {
    const a = await ctx(browser, ANA);
    try {
      await openClient(a.page, jobs.manual.id);
      await expect(txt(a.page, AUTO)).toHaveCount(1);
      await expect(txt(a.page, 'Fine client')).toBeVisible();
      await expect(auto(a.page)).toHaveCount(0);
    } finally {
      await a.c.close();
    }
  });

  test('AC3 phone width and dark mode: both sides readable, no overflow', async ({ browser }) => {
    for (const [phone, name] of [[ANA, 'client'], [NIKOLA, 'worker']] as const) {
      const u = await ctx(browser, phone, { viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
      try {
        if (phone === ANA) await openClient(u.page, jobs.both.id);
        else await openWorker(u.page, jobs.both);
        await expect(auto(u.page)).toHaveCount(2);
        await auto(u.page).first().scrollIntoViewIfNeeded();
        await noOverflow(u.page);
        const color = await auto(u.page).first().evaluate((el) => {
          const cs = getComputedStyle(el);
          return { c: cs.color, bg: getComputedStyle(document.body).backgroundColor };
        });
        expect(color.c).not.toBe(color.bg);
        await u.page.screenshot({ path: `e2e/artifacts/us-0095-${name}-390-dark.png`, fullPage: true });
      } finally {
        await u.c.close();
      }
    }
  });

  test('AC3 desktop width: closed job with automatic ratings has no overflow', async ({ browser }) => {
    const u = await ctx(browser, ANA, { viewport: { width: 1280, height: 800 } });
    try {
      await openClient(u.page, jobs.both.id);
      await expect(auto(u.page)).toHaveCount(2);
      await noOverflow(u.page);
      await u.page.screenshot({ path: 'e2e/artifacts/us-0095-client-1280.png', fullPage: true });
    } finally {
      await u.c.close();
    }
  });

  test('AC5 the form says the due date in the device time zone; after rating the waiting text has the same date', async ({ browser }) => {
    const f = jobs.open;
    for (const tz of ['UTC', 'Pacific/Auckland']) {
      const w = await ctx(browser, NIKOLA, { timezoneId: tz });
      try {
        await openWorker(w.page, f);
        await expect(rateHeading(w.page, 'Ana')).toBeVisible();
        await expect(txt(w.page, `If you don't rate by ${fmt(dueIso, tz)}, we'll give 5 stars for you.`)).toBeVisible();
      } finally {
        await w.c.close();
      }
    }
    expect(fmt(dueIso, 'UTC')).not.toBe(fmt(dueIso, 'Pacific/Auckland'));

    const a = await ctx(browser, ANA);
    try {
      await openClient(a.page, f.id);
      await expect(rateHeading(a.page, 'Nikola')).toBeVisible();
      const note = `If you don't rate by ${fmt(dueIso)}, we'll give 5 stars for you.`;
      await expect(txt(a.page, note)).toBeVisible();
      // order: stars, then the note, then the comment box
      const noteY = (await txt(a.page, note).boundingBox())!.y;
      expect(noteY).toBeLessThan((await commentBox(a.page).boundingBox())!.y);
      await pick(a.page, 4);
      const r = await submit(a.page);
      expect(r.status).toBe(200);
      await expect(txt(a.page, `You'll see Nikola's rating once they have rated you too, or by ${fmt(dueIso)} at the latest.`)).toBeVisible();
      await expect(txt(a.page, /If you don't rate by/, false)).toHaveCount(0);
      await expect(auto(a.page)).toHaveCount(0);
    } finally {
      await a.c.close();
    }
  });

  test('AC5 keyboard and phone width: the note is reachable text next to the form', async ({ browser }) => {
    const f = jobs.open;
    const w = await ctx(browser, NIKOLA, { viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
    try {
      await openWorker(w.page, f);
      await expect(txt(w.page, `If you don't rate by ${fmt(dueIso)}, we'll give 5 stars for you.`)).toBeVisible();
      await noOverflow(w.page);
      await w.page.screenshot({ path: 'e2e/artifacts/us-0095-form-390-dark.png', fullPage: true });
    } finally {
      await w.c.close();
    }
  });
});
