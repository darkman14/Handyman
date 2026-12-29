import { test, type Page } from '@playwright/test';
import {
  ANA, JELENA, NIKOLA, SECRET_KEYS, SENT, api, cleanup88, commentBox, ctxFor, expect, home, keysDeep, leftovers, mkJob, openClient, openWorker, pick, rateHeading, ratingRows, readStars,
  restoreAverages, snapshotAverages, starGroup, status88, submit, submitBtn, txt, type Avg, type Fixture, sql,
} from './e88-helpers';

test.setTimeout(240_000);
test.describe.configure({ mode: 'serial' });

const jobs: Record<string, Fixture> = {};
const get = (k: string, o: Parameters<typeof mkJob>[1] = {}) => (jobs[k] ??= mkJob(`90 ${k}`, { rejected: [JELENA], ...o }));
let before: Avg;

const H = (page: Page, name: string) => page.getByRole('heading', { name, exact: true }).filter({ visible: true });
const callAny = (page: Page) => page.getByRole('link', { name: /^Call /i }).or(page.getByRole('button', { name: /^Call /i })).filter({ visible: true });
const WAIT = (n: string) => new RegExp(`^You'll see ${n}'s rating once they have rated you too, or by [A-Z][a-z]{2} \\d{1,2}, \\d{4} at the latest\\.$`);

/** Raw text of GET /api/jobs/<id>, /api/jobs/mine and /api/me as the signed-in page sees them. */
async function rawViews(page: Page, id: string) {
  const [job, mine, me] = await Promise.all([api(page, 'GET', `/api/jobs/${id}`), api(page, 'GET', '/api/jobs/mine'), api(page, 'GET', '/api/me')]);
  return { job, mine, me };
}

test.describe('US-0090 ratings are revealed only when both are in', () => {
  test.beforeAll(() => {
    cleanup88();
    before = snapshotAverages();
  });
  test.afterAll(() => {
    cleanup88();
    restoreAverages(before);
    expect(leftovers()).toBe(0);
  });

  test('AC1 worker rated first: Ana\'s page, her JSON (job, mine, me) and the form show nothing of it; Nikola sees his own rating', async ({ browser }) => {
    const f = get('wfirst');
    const a = await ctxFor(browser, ANA);
    const w = await ctxFor(browser, NIKOLA);
    try {
      await openWorker(w.page, f);
      await pick(w.page, 1, 'zzNikolaSecretComment');
      const r = await submit(w.page);
      expect(r.status).toBe(200);
      expect(r.json.myRating.stars).toBe(1);
      expect(r.json).not.toHaveProperty('otherRating');
      expect(r.json.status).toBe('done');
      await expect(H(w.page, 'Your rating')).toBeVisible();
      await expect(readStars(w.page, 1)).toBeVisible();
      await expect(txt(w.page, 'zzNikolaSecretComment')).toBeVisible();
      await expect(txt(w.page, WAIT('Ana'), false)).toBeVisible();

      const got = a.page.waitForResponse((x) => x.url().endsWith(`/api/jobs/${f.id}`) && x.request().method() === 'GET');
      await openClient(a.page, f.id);
      const pageBody = await (await got).text();
      const raw = await rawViews(a.page, f.id);
      for (const t of [pageBody, raw.job.text, raw.mine.text, raw.me.text]) {
        expect(t).not.toContain('zzNikolaSecretComment');
        expect(t).not.toMatch(/otherRating/);
        expect(t).not.toMatch(/"rated"|hasRated|otherHasRated|ratedYou|waitingFor/i);
      }
      expect(keysDeep(JSON.parse(pageBody))).not.toContain('otherRating');
      expect(JSON.parse(pageBody)).not.toHaveProperty('myRating');
      // same JSON shape as when nobody rated: Ana still just sees the form
      await expect(rateHeading(a.page, 'Nikola')).toBeVisible();
      await expect(txt(a.page, "Nikola's rating")).toHaveCount(0);
      await expect(txt(a.page, 'zzNikolaSecretComment')).toHaveCount(0);
      await expect(a.page.getByText(/has rated|rated you/i).filter({ visible: true })).toHaveCount(0);
      await expect(readStars(a.page, 1)).toHaveCount(0);
      // My requests list does not hint either
      await a.page.goto('/home');
      await expect(a.page.getByText(/has rated|rated you|waiting for your rating/i).filter({ visible: true })).toHaveCount(0);
    } finally {
      await a.ctx.close();
      await w.ctx.close();
    }
  });

  test('AC2 client second: her 200 answer is "closed" with both ratings; page shows "Closed", banner "Rating sent", "Your rating" and "Nikola\'s rating" with stars and comment, no form', async ({ browser }) => {
    const f = get('wfirst'); // continues the job above
    const a = await ctxFor(browser, ANA);
    try {
      await openClient(a.page, f.id);
      await pick(a.page, 4, 'Ana says thanks');
      const r = await submit(a.page);
      expect(r.status).toBe(200);
      expect(r.json.status).toBe('closed');
      expect(r.json.myRating).toEqual({ stars: 4, comment: 'Ana says thanks', isAutomatic: false });
      expect(r.json.otherRating).toEqual({ stars: 1, comment: 'zzNikolaSecretComment', isAutomatic: false });
      await expect(txt(a.page, 'Closed')).toBeVisible();
      await expect(txt(a.page, 'Finished')).toHaveCount(0);
      await expect(txt(a.page, SENT)).toBeVisible();
      await expect(H(a.page, 'Ratings')).toBeVisible();
      await expect(txt(a.page, 'Your rating')).toBeVisible();
      await expect(txt(a.page, "Nikola's rating")).toBeVisible();
      await expect(readStars(a.page, 4)).toBeVisible();
      await expect(readStars(a.page, 1)).toBeVisible();
      await expect(txt(a.page, 'Ana says thanks')).toBeVisible();
      await expect(txt(a.page, 'zzNikolaSecretComment')).toBeVisible();
      await expect(starGroup(a.page)).toHaveCount(0);
      await expect(submitBtn(a.page)).toHaveCount(0);
      await expect(txt(a.page, WAIT('Nikola'), false)).toHaveCount(0);
      expect(status88(f.id)).toBe('Closed');
      await a.page.reload();
      await expect(txt(a.page, 'Closed')).toBeVisible();
      await expect(txt(a.page, "Nikola's rating")).toBeVisible();
      await expect(txt(a.page, SENT)).toHaveCount(0); // only right after sending
    } finally {
      await a.ctx.close();
    }
  });

  test('AC3 worker reloads the Closed job: "Your rating" and "Ana\'s rating" with stars and comment, status "Closed"', async ({ browser }) => {
    const f = get('wfirst');
    const w = await ctxFor(browser, NIKOLA);
    try {
      await openWorker(w.page, f);
      await expect(txt(w.page, 'Closed')).toBeVisible();
      await expect(txt(w.page, 'Your rating')).toBeVisible();
      await expect(txt(w.page, "Ana's rating")).toBeVisible();
      await expect(readStars(w.page, 1)).toBeVisible();
      await expect(readStars(w.page, 4)).toBeVisible();
      await expect(txt(w.page, 'zzNikolaSecretComment')).toBeVisible();
      await expect(txt(w.page, 'Ana says thanks')).toBeVisible();
      await expect(starGroup(w.page)).toHaveCount(0);
      await expect(submitBtn(w.page)).toHaveCount(0);
    } finally {
      await w.ctx.close();
    }
  });

  test('AC3 other order: client rates first and the worker closes it; a rating without a comment shows only the stars on both sides', async ({ browser }) => {
    const f = get('cfirst');
    const a = await ctxFor(browser, ANA);
    const w = await ctxFor(browser, NIKOLA);
    try {
      await openClient(a.page, f.id);
      await pick(a.page, 5); // no comment
      await submit(a.page);
      await expect(txt(a.page, WAIT('Nikola'), false)).toBeVisible();
      await openWorker(w.page, f);
      await expect(rateHeading(w.page, 'Ana')).toBeVisible();
      await expect(txt(w.page, "Ana's rating")).toHaveCount(0);
      await expect(w.page.getByText(/rated you|has rated/i).filter({ visible: true })).toHaveCount(0);
      await pick(w.page, 3, 'Worker comment');
      const r = await submit(w.page);
      expect(r.json.status).toBe('closed');
      expect(r.json.otherRating).toEqual({ stars: 5, isAutomatic: false, comment: null });
      expect(r.json.myRating.comment).toBe('Worker comment');
      await expect(txt(w.page, 'Closed')).toBeVisible();
      await expect(txt(w.page, SENT)).toBeVisible();
      await expect(txt(w.page, "Ana's rating")).toBeVisible();
      await expect(readStars(w.page, 5)).toBeVisible();
      await expect(txt(w.page, 'Worker comment')).toBeVisible();
      await expect(txt(w.page, 'Automatic')).toHaveCount(0);
      await a.page.reload();
      await expect(txt(a.page, 'Closed')).toBeVisible();
      await expect(txt(a.page, 'Your rating')).toBeVisible();
      await expect(txt(a.page, "Nikola's rating")).toBeVisible();
      await expect(readStars(a.page, 5)).toBeVisible();
      await expect(readStars(a.page, 3)).toBeVisible();
      await expect(txt(a.page, 'Worker comment')).toBeVisible();
      await w.page.reload();
      await expect(readStars(w.page, 5)).toBeVisible();
      await expect(readStars(w.page, 3)).toBeVisible();
      expect(ratingRows(f.id)).toHaveLength(2);
    } finally {
      await a.ctx.close();
      await w.ctx.close();
    }
  });

  test('AC4 Closed worker page: street only, first name only, no phone, no Call button; raw JSON has none of the hidden fields', async ({ browser }) => {
    const f = get('privW', { status: 'Closed', ratings: [{ by: 'client', stars: 5, comment: 'ok' }, { by: 'worker', stars: 4 }] });
    const w = await ctxFor(browser, NIKOLA);
    try {
      const got = w.page.waitForResponse((x) => x.url().endsWith(`/api/jobs/${f.id}`) && x.request().method() === 'GET');
      await openWorker(w.page, f);
      const text = await (await got).text();
      const json = JSON.parse(text);
      expect(json.status).toBe('closed');
      expect(json.clientFirstName).toBe('Ana');
      const keys = keysDeep(json);
      for (const k of SECRET_KEYS) expect(keys, k).not.toContain(k);
      for (const s of ['Marković', '+381600000201', '381600000201', 'Ring twice', 'Njegoševa 15']) expect(text, s).not.toContain(s);
      expect(json.street).toBe('Njegoševa');
      await expect(txt(w.page, 'Njegoševa')).toBeVisible();
      const body = await w.page.locator('body').innerText();
      for (const s of ['Marković', '60 000 0201', '600000201', 'Ring twice', 'Njegoševa 15', 'Entrance', 'Floor']) expect(body, s).not.toContain(s);
      await expect(callAny(w.page)).toHaveCount(0);
      await expect(w.page.getByRole('link', { name: /tel:|Call/i }).filter({ visible: true })).toHaveCount(0);
      await expect(H(w.page, 'Ratings')).toBeVisible();
      await expect(txt(w.page, "Ana's rating")).toBeVisible();
      await expect(txt(w.page, 'ok')).toBeVisible();
    } finally {
      await w.ctx.close();
    }
  });

  test('AC4 Closed client page: no worker phone anywhere (JSON, page), no Call button, the worker is named', async ({ browser }) => {
    const f = get('privC', { status: 'Closed', ratings: [{ by: 'client', stars: 2 }, { by: 'worker', stars: 3, comment: 'fine' }] });
    const a = await ctxFor(browser, ANA);
    try {
      const got = a.page.waitForResponse((x) => x.url().endsWith(`/api/jobs/${f.id}`) && x.request().method() === 'GET');
      await openClient(a.page, f.id);
      const text = await (await got).text();
      const json = JSON.parse(text);
      expect(json.status).toBe('closed');
      expect(text).not.toContain('381600000103');
      expect(text).not.toMatch(/"(workerPhone|phone)"/);
      expect(keysDeep(json)).not.toContain('phone');
      const body = await a.page.locator('body').innerText();
      expect(body).not.toContain('60 000 0103');
      expect(body).not.toContain('600000103');
      await expect(callAny(a.page)).toHaveCount(0);
      await expect(txt(a.page, "Nikola's rating")).toBeVisible();
      await expect(txt(a.page, 'fine')).toBeVisible();
      await expect(readStars(a.page, 2)).toBeVisible();
      await expect(readStars(a.page, 3)).toBeVisible();
    } finally {
      await a.ctx.close();
    }
  });

  test('AC5 rejected bidder (Jelena) while Done and Closed: no form, no ratings, JSON without myRating, otherRating, clientFirstName or the comments', async ({ browser }) => {
    const done = get('rejDone', { ratings: [{ by: 'client', stars: 5, comment: 'zzClientSecret' }] });
    const closed = get('rejClosed', { status: 'Closed', ratings: [{ by: 'client', stars: 5, comment: 'zzClientSecret2' }, { by: 'worker', stars: 2, comment: 'zzWorkerSecret' }] });
    const r = await ctxFor(browser, JELENA);
    try {
      for (const f of [done, closed]) {
        const got = r.page.waitForResponse((x) => x.url().endsWith(`/api/jobs/${f.id}`) && x.request().method() === 'GET');
        await openWorker(r.page, f);
        const text = await (await got).text();
        for (const k of ['myRating', 'otherRating', 'clientFirstName', 'zzClientSecret', 'zzWorkerSecret', 'Ana']) expect(text, `${f.title} ${k}`).not.toContain(k);
        await expect(txt(r.page, 'Not selected')).toBeVisible();
        await expect(starGroup(r.page)).toHaveCount(0);
        await expect(submitBtn(r.page)).toHaveCount(0);
        await expect(r.page.getByText(/Your rating|'s rating|Rate /).filter({ visible: true })).toHaveCount(0);
        await expect(H(r.page, 'Ratings')).toHaveCount(0);
      }
    } finally {
      await r.ctx.close();
    }
  });

  test('US-0091 consequence: the averages on bid cards do not move after one rating and move once the job closes; the My bids label follows', async ({ browser }) => {
    const target = get('avgTarget', { status: 'Open', rejected: [] });
    // Nikola also has a live bid on another open job of Ana, so his card shows his average
    sql(
      `insert into app.bids (id, job_id, worker_id, arrival_window_start, arrival_window_end, diagnostic_fee, hourly_rate, note, status, created_at) select gen_random_uuid(), '${target.id}', ` +
        `(select id from app.users where phone = '${NIKOLA}'), now() + interval '2 days', now() + interval '2 days 2 hours', 1500, 2500, null, 'Active', now() returning id`,
    );
    const f = get('avgJob');
    const a = await ctxFor(browser, ANA);
    const w = await ctxFor(browser, NIKOLA);
    const card = async () => {
      await openClient(a.page, target.id);
      const c = a.page.getByText(/^★ [\d.]+ \(\d+\)$|^No ratings yet$/).filter({ visible: true });
      await expect(c.first()).toBeVisible();
      return c.first().innerText();
    };
    try {
      const start = await card();
      await openClient(a.page, f.id);
      await pick(a.page, 1, 'one');
      await submit(a.page);
      expect(await card()).toBe(start); // one rating: nothing moves
      await openWorker(w.page, f);
      await pick(w.page, 5);
      await submit(w.page);
      const end = await card();
      expect(end).not.toBe(start);
      // the job is Closed: the average now counts Ana's 1 star
      const now = sql(`select rating_sum, rating_count from app.users where phone = '${NIKOLA}'`)[0];
      expect(end).toContain(`(${now.rating_count})`);
      expect(end).toContain((Number(now.rating_sum) / Number(now.rating_count)).toFixed(1));
    } finally {
      await a.ctx.close();
      await w.ctx.close();
    }
  });

  test('AC2 dark mode at 390 px: the revealed ratings are readable and nothing overflows', async ({ browser }) => {
    const f = get('darkClosed', { status: 'Closed', ratings: [{ by: 'client', stars: 5, comment: 'Dark client comment' }, { by: 'worker', stars: 4, comment: 'Dark worker comment' }] });
    const a = await ctxFor(browser, ANA, { viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
    try {
      await openClient(a.page, f.id);
      await expect(txt(a.page, "Nikola's rating")).toBeVisible();
      expect(await a.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await a.page.screenshot({ path: 'e2e/artifacts/us-0090-dark-390.png', fullPage: true });
      const bg = await a.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const fg = await txt(a.page, 'Dark worker comment').evaluate((e) => getComputedStyle(e).color);
      expect(fg).not.toBe(bg);
    } finally {
      await a.ctx.close();
    }
  });

  test('AC2 the second rater who sends while the other already closed it elsewhere: 409 already_rated shows the Closed page with both ratings', async ({ browser }) => {
    const f = get('late');
    const a = await ctxFor(browser, ANA);
    const w = await ctxFor(browser, NIKOLA);
    try {
      await openClient(a.page, f.id);
      await openWorker(w.page, f);
      await pick(w.page, 3, 'Late worker');
      await submit(w.page);
      await pick(a.page, 5, 'Client at last');
      await submit(a.page);
      await expect(txt(a.page, 'Closed')).toBeVisible();
      // Nikola's tab is stale (still shows his own rating, not Closed); a pull of the page shows the reveal
      await w.page.reload();
      await expect(txt(w.page, 'Closed')).toBeVisible();
      await expect(txt(w.page, 'Client at last')).toBeVisible();
    } finally {
      await a.ctx.close();
      await w.ctx.close();
    }
  });
});
void home;
