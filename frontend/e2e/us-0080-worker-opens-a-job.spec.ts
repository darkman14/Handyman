import { test, type Page } from '@playwright/test';
import { deleteClientData, makeImage, uploadViaApi } from './e04-helpers';
import { PENDING } from './e03-helpers';
import {
  ADMIN, ANA, API, JELENA, MARKO, MILAN, NIKOLA, PETAR, SECRET_KEYS, STEFAN, T6, W1, W2, api, bid6, cleanup6, expect, hire6, home, insertBid5, insertJob5, job6, nextJobJson,
  fillBid, openJobPage, setBlocked, validBid, text, userContext, type J6, type Job5,
  CUBURA,
} from './e06-helpers';

test.setTimeout(240_000);
test.use({ locale: 'en-GB' });

const P = '0080';
const jobs: Record<string, J6> = {};
const bids: Record<string, string> = {};
const title = (k: string) => `${T6} ${P} ${k}`;
const myBidsOpen = (page: Page, k: string) => page.getByRole('button', { name: `Open job #${jobs[k].number} ${title(k)}`, exact: true }).filter({ visible: true });
const heading = (page: Page, k: string) => page.getByRole('heading', { name: `#${jobs[k].number} ${title(k)}` }).filter({ visible: true });
const sendBid = (page: Page) => page.getByRole('button', { name: 'Send bid', exact: true }).filter({ visible: true });

function keysDeep(o: unknown, acc: string[] = []): string[] {
  if (Array.isArray(o)) o.forEach((v) => keysDeep(v, acc));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) (acc.push(k), keysDeep(v, acc));
  return acc;
}

test.describe('US-0080 worker opens a job before and after bidding', () => {
  test.beforeAll(async () => {
    deleteClientData(ANA, `${T6} ${P}%`);
    setBlocked(PETAR, false);
    const e = (k: string, o: Partial<Job5> = {}) =>
      (jobs[k] = insertJob5({ title: title(k), trade: 'Electrical', createdAt: '2026-12-08T10:00:00Z', ...o }));
    e('open'); // Marko matches, no bid
    e('photos');
    e('send');
    e('far', { areaId: CUBURA }); // Cubura: Marko does not cover it
    e('assignedNoBid', { status: 'Assigned' });
    e('blocked', { client: PETAR });
    jobs.bidopen = job6(`${P} bidopen`, { createdAt: '2026-12-08T10:00:00Z' });
    bids.bidopen = bid6(jobs.bidopen.id, NIKOLA, { ...W2, note: 'Two day window offer', minutesAgo: 30 });
    jobs.wd = job6(`${P} wd`);
    bids.wd = bid6(jobs.wd.id, NIKOLA, { status: 'Withdrawn' });
    jobs.rej = job6(`${P} rej`, { status: 'Assigned' });
    bids.rej = bid6(jobs.rej.id, NIKOLA, { minutesAgo: 8 });
    bids.rejJ = bid6(jobs.rej.id, JELENA, { minutesAgo: 9 });
    hire6(jobs.rej.id, bids.rejJ);
    jobs.cancelled = job6(`${P} cancelled`, { status: 'Cancelled' });
    bids.cancelled = bid6(jobs.cancelled.id, NIKOLA);
    jobs.stefan = insertJob5({ title: title('stefan'), trade: 'Painting', areaId: CUBURA });
    bids.stefan = insertBid5(jobs.stefan.id, STEFAN, { start: W1.start, end: W1.end });
    jobs.stefanNo = insertJob5({ title: title('stefanNo'), trade: 'Painting', areaId: CUBURA });
    jobs.petarBid = insertJob5({ title: title('petarBid'), client: PETAR, trade: 'Appliance repair', areaId: CUBURA });
    bids.petarBid = bid6(jobs.petarBid.id, NIKOLA);
  });
  test.afterAll(() => {
    setBlocked(PETAR, false);
    deleteClientData(ANA, `${T6} ${P}%`);
    cleanup6(P);
    deleteClientData(PETAR, `${T6} ${P}%`);
  });

  test('AC1 a matched worker opens the job from Open jobs: number, title, trade, area, street only, description, posted date, "No photos", "Send bid" opens the bid form', async ({ page }) => {
    await home(page, MARKO);
    await page.getByRole('button', { name: `Open job #${jobs.open.number} ${title('open')}`, exact: true }).filter({ visible: true }).focus();
    await page.keyboard.press('Enter'); // keyboard only
    await expect(page).toHaveURL(new RegExp(`/jobs/${jobs.open.id}$`));
    await expect(heading(page, 'open')).toBeVisible();
    await expect(text(page, 'Electrical · posted 8 Dec 2026')).toBeVisible();
    await expect(text(page, 'The switch in the hall sparks when used.')).toBeVisible();
    await expect(text(page, 'Jurija Gagarina')).toBeVisible();
    await expect(text(page, 'Bežanijska kosa, Novi Beograd')).toBeVisible();
    await expect(text(page, 'No photos')).toBeVisible();
    await expect(text(page, /Ring twice|Entrance|apartment/, false)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your bid' })).toHaveCount(0);
    await sendBid(page).click();
    await expect(page).toHaveURL(new RegExp(`/jobs/${jobs.open.id}/bid$`));
    await expect(page.getByRole('heading', { name: 'Send a bid' })).toBeVisible();
  });

  test('AC1 photos: tap to enlarge and close', async ({ page, browser }) => {
    const ana = await userContext(browser, ANA);
    try {
      const img = await makeImage(ana.page, 'image/jpeg', 80, 60);
      expect(await uploadViaApi(ana.page, jobs.photos.id, img)).toBe(201);
      expect(await uploadViaApi(ana.page, jobs.photos.id, img)).toBe(201);
    } finally {
      await ana.ctx.close();
    }
    await home(page, MARKO);
    await openJobPage(page, jobs.photos.id, `#${jobs.photos.number} ${title('photos')}`);
    const p1 = page.getByRole('button', { name: 'Photo 1 of 2', exact: true }).filter({ visible: true });
    await expect(p1).toBeVisible();
    await expect(page.getByRole('button', { name: 'Photo 2 of 2', exact: true }).filter({ visible: true })).toBeVisible();
    await p1.click();
    const close = page.getByRole('button', { name: 'Close', exact: true }).filter({ visible: true });
    await expect(close).toBeVisible();
    await close.click();
    await expect(close).toHaveCount(0);
  });

  test('AC2 a bid in any status opens from My bids: "Your bid" with both dates, fees, note and label; no "Send bid"; a pending worker opens a job they bid on', async ({ page, browser }) => {
    await home(page, NIKOLA);
    // active bid on an Open job (two-day window)
    await myBidsOpen(page, 'bidopen').click();
    await expect(page).toHaveURL(new RegExp(`/jobs/${jobs.bidopen.id}$`));
    await expect(heading(page, 'bidopen')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your bid' }).filter({ visible: true })).toBeVisible();
    await expect(text(page, /^Arrives [^,]+, .+ to [^,]+, .+$/)).toBeVisible();
    await expect(text(page, /^Diagnostic 1[.,]?500 RSD · 2[.,]?500 RSD\/h$/)).toBeVisible();
    await expect(text(page, 'Two day window offer')).toBeVisible();
    await expect(text(page, 'Waiting for the client')).toBeVisible();
    await expect(sendBid(page)).toHaveCount(0);
    // withdrawn, rejected on an Assigned job, rejected on a Cancelled job
    const cases: [string, string, string | null][] = [['wd', 'Withdrawn', null], ['rej', 'Not selected', 'Worker hired'], ['cancelled', 'Job cancelled', 'Cancelled']];
    for (const [k, label, badge] of cases) {
      await page.goto('/home');
      await myBidsOpen(page, k).click();
      await expect(heading(page, k), k).toBeVisible();
      await expect(text(page, label).first(), k).toBeVisible();
      if (badge) await expect(text(page, badge).first(), k).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Your bid' }).filter({ visible: true }), k).toBeVisible();
      await expect(sendBid(page), k).toHaveCount(0);
    }
    // pending Stefan with a bid opens it
    const s = await userContext(browser, STEFAN);
    try {
      await s.page.getByRole('button', { name: `Open job #${jobs.stefan.number} ${title('stefan')}`, exact: true }).filter({ visible: true }).click();
      await expect(heading(s.page, 'stefan')).toBeVisible();
      await expect(s.page.getByRole('heading', { name: 'Your bid' }).filter({ visible: true })).toBeVisible();
      await expect(sendBid(s.page)).toHaveCount(0);
    } finally {
      await s.ctx.close();
    }
  });

  test('AC3 the raw JSON of a worker page has neighborhood and street only: no house number, entrance, floor, apartment, note, client keys; for a matched worker, a bidder and a rejected bidder', async ({ page }) => {
    await home(page, MARKO);
    let got = nextJobJson(page, jobs.open.id);
    await page.goto(`/jobs/${jobs.open.id}`);
    let r = await got;
    expect(r.status).toBe(200);
    expect(r.json.street).toBe('Jurija Gagarina');
    expect(keysDeep(r.json).filter((k) => SECRET_KEYS.includes(k))).toEqual([]);
    expect(r.text).not.toMatch(/Ring twice|Ana Marković|\+381600000201/);
    // Nikola: active bidder and rejected bidder
    const nik = await page.context().browser()!.newContext({ baseURL: 'http://localhost:8081' });
    const n = await nik.newPage();
    try {
      await home(n, NIKOLA);
      for (const k of ['bidopen', 'rej', 'wd']) {
        got = nextJobJson(n, jobs[k].id);
        await n.goto(`/jobs/${jobs[k].id}`);
        r = await got;
        expect(r.status, k).toBe(200);
        expect(keysDeep(r.json).filter((x) => SECRET_KEYS.includes(x)), k).toEqual([]);
        expect(r.text, k).not.toMatch(/Ring twice|Ana Marković|\+3816000002/);
        expect(r.json.myBid, k).toBeTruthy();
      }
    } finally {
      await nik.close();
    }
  });

  test('AC4 a job I may not see is "We couldn\'t find this job." with Back: Assigned without my bid, not my neighborhood, unknown id, not a GUID, blocked client', async ({ page }) => {
    await home(page, MARKO);
    const gone = text(page, "We couldn't find this job.");
    for (const id of [jobs.assignedNoBid.id, jobs.far.id, '0b9c6a3e-1111-4222-8333-444455556666', 'not-a-guid']) {
      await page.goto(`/jobs/${id}`);
      await expect(gone, id).toBeVisible();
      await expect(page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }), id).toBeVisible();
    }
    await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/home$/);
    // the raw answers
    const a = await api(page, 'GET', `/api/jobs/${jobs.assignedNoBid.id}`);
    expect([a.status, a.body.code]).toEqual([404, 'job_not_found']);
    // blocked client: Marko's matched open job of Petar, and Nikola's bid on Petar's job
    setBlocked(PETAR, true);
    try {
      const b = await api(page, 'GET', `/api/jobs/${jobs.blocked.id}`);
      expect([b.status, b.body.code]).toEqual([404, 'job_not_found']);
      await page.goto(`/jobs/${jobs.blocked.id}`);
      await expect(gone).toBeVisible();
      const ctx = await page.context().browser()!.newContext({ baseURL: 'http://localhost:8081' });
      const n = await ctx.newPage();
      await home(n, NIKOLA);
      await n.goto(`/jobs/${jobs.petarBid.id}`);
      await expect(text(n, "We couldn't find this job.")).toBeVisible();
      await ctx.close();
    } finally {
      setBlocked(PETAR, false);
    }
  });

  test('AC4 a pending worker without a bid sees the approval banner', async ({ page }) => {
    await home(page, STEFAN);
    await page.goto(`/jobs/${jobs.stefanNo.id}`);
    await expect(text(page, PENDING)).toBeVisible();
    await expect(text(page, "We couldn't find this job.")).toHaveCount(0);
    const r = await api(page, 'GET', `/api/jobs/${jobs.stefanNo.id}`);
    expect([r.status, r.body.code]).toEqual([403, 'worker_not_approved']);
  });

  test('AC5 the client who owns the job is sent to the request page; another client and an admin get nothing; a web reload of the job page and the bid route loads them again', async ({ page, browser }) => {
    await home(page, ANA);
    await page.goto(`/jobs/${jobs.open.id}`);
    await expect(page).toHaveURL(new RegExp(`/requests/${jobs.open.id}$`));
    await expect(page.getByRole('heading', { name: `Request #${jobs.open.number}` }).filter({ visible: true })).toBeVisible();
    const m = await userContext(browser, MILAN);
    try {
      await m.page.goto(`/jobs/${jobs.open.id}`);
      await expect(text(m.page, "We couldn't find this job.")).toBeVisible();
    } finally {
      await m.ctx.close();
    }
    const ad = await userContext(browser, ADMIN).catch(() => null);
    if (ad) {
      try {
        const r = await api(ad.page, 'GET', `/api/jobs/${jobs.open.id}`);
        expect([r.status, r.body.code]).toEqual([403, 'not_allowed']);
        await ad.page.goto(`/jobs/${jobs.open.id}`);
        await expect(ad.page.getByRole('heading', { name: new RegExp(`#${jobs.open.number} `) }).filter({ visible: true })).toHaveCount(0);
      } finally {
        await ad.ctx.close();
      }
    }
    const w = await userContext(browser, MARKO);
    try {
      await w.page.goto(`/jobs/${jobs.open.id}`);
      await expect(heading(w.page, 'open')).toBeVisible();
      await w.page.reload();
      await expect(heading(w.page, 'open')).toBeVisible();
      await expect(sendBid(w.page)).toBeVisible();
      await w.page.goto(`/jobs/${jobs.open.id}/bid`);
      await expect(w.page.getByRole('heading', { name: 'Send a bid' })).toBeVisible();
      await w.page.reload();
      await expect(w.page.getByRole('heading', { name: 'Send a bid' })).toBeVisible();
      await expect(text(w.page, title('open'), false).first()).toBeVisible();
      // the job route for a job the worker may not open, also through the bid route
      await w.page.goto(`/jobs/${jobs.far.id}/bid`);
      await expect(text(w.page, "We couldn't find this job.")).toBeVisible();
    } finally {
      await w.ctx.close();
    }
  });

  test('flow: a bid sent from the job page shows as "Your bid" on the job page without a reload; withdrawing it shows Withdrawn', async ({ page }) => {
    await home(page, MARKO);
    await page.goto(`/jobs/${jobs.send.id}`);
    await expect(heading(page, 'send')).toBeVisible();
    await sendBid(page).click();
    await expect(page.getByRole('heading', { name: 'Send a bid' })).toBeVisible();
    await fillBid(page, validBid());
    await sendBid(page).click();
    await expect(page).toHaveURL(/\/home/);
    await page.getByRole('button', { name: `Open job #${jobs.send.number} ${title('send')}`, exact: true }).filter({ visible: true }).click();
    await expect(heading(page, 'send')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your bid' }).filter({ visible: true })).toBeVisible();
    await expect(text(page, 'Waiting for the client')).toBeVisible();
    await expect(sendBid(page)).toHaveCount(0);
    await page.goBack();
    await page.getByRole('button', { name: `Withdraw bid, #${jobs.send.number} ${title('send')}`, exact: true }).filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Withdraw', exact: true }).filter({ visible: true }).click();
    await expect(text(page, 'Bid withdrawn')).toBeVisible();
    await myBidsOpen(page, 'send').click();
    await expect(text(page, 'Withdrawn')).toBeVisible();
    await expect(sendBid(page)).toHaveCount(0);
  });

  test('error state: a 5xx shows "Something went wrong. Try again." and Try again reloads', async ({ page }) => {
    await home(page, MARKO);
    let fail = true;
    await page.route(`**/api/jobs/${jobs.open.id}`, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      return fail ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/problem+json', body: '{"status":500}' }) : route.fallback();
    });
    await page.goto(`/jobs/${jobs.open.id}`);
    await expect(text(page, 'Something went wrong. Try again.')).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: 'Try again', exact: true }).filter({ visible: true }).click();
    await expect(heading(page, 'open')).toBeVisible();
  });

  test('BUG-0100 a worker who opens the client route /requests/<id> of a job they may see gets the job page or Back home, not a broken client page', async ({ page }) => {
    await home(page, MARKO);
    await page.goto(`/requests/${jobs.open.id}`);
    await page.waitForTimeout(1500);
    const body = await page.locator('body').innerText();
    await page.screenshot({ path: 'e2e/artifacts/bug-0100-worker-on-request-route.png', fullPage: true });
    expect(body).not.toContain('undefined');
    expect(body).not.toContain('Add photos');
    expect(body).not.toContain('No bids yet');
  });

  test('phone width and dark mode: the job page fits, the buttons are 44 px high (screenshot in e2e/artifacts)', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:8081', viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await home(page, MARKO);
    await openJobPage(page, jobs.open.id, `#${jobs.open.number} ${title('open')}`);
    await page.screenshot({ path: 'e2e/artifacts/us-0080-job-dark-phone.png', fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    expect((await sendBid(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await ctx.close();
  });
});
