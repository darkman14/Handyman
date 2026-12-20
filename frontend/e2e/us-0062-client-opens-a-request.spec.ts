import { test, type Page, type Route } from '@playwright/test';
import { CORS, ERROR, N_WORKER2 as C3, NIKOLA, deleteProfile, expect, signIn } from './e03-helpers';
import { PETAR, api, deleteClientData, insertBid, insertJob, jobsOf, newClient } from './e04-helpers';

test.setTimeout(150_000);
test.use({ locale: 'en-GB' }); // dates are shown in the device locale

const T = 'QA e04 0062';
const JELENA = '+381600000102';
const MARKO = '+381600000101';
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name }).filter({ visible: true });
const text = (page: Page, t: string | RegExp) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });

async function openFromList(page: Page, title: string) {
  await page.getByRole('button', { name: new RegExp(`^#\\d+ ${title}\\. `) }).click();
  await expect(page).toHaveURL(/\/requests\/[0-9a-f-]{36}$/);
}

test.describe('US-0062 client opens a request', () => {
  test.beforeAll(() => deleteClientData(C3, 'QA e04%'));
  test.afterEach(() => deleteClientData(C3, 'QA e04%'));
  test.afterAll(() => deleteProfile(C3));

  test('AC1 a row opens the request page with number, title, status, trade, date, description and the full address', async ({ page }) => {
    await newClient(page, C3);
    insertJob(C3, { title: `${T} Dishwasher does not drain`, createdAt: '2026-12-08T10:00:00Z', entrance: '2', floor: '3', apartment: '12', note: 'Ring the bell marked Marković; the gate code is 1234.' });
    await page.reload();
    await openFromList(page, `${T} Dishwasher does not drain`);
    const n = jobsOf(C3)[0].number;
    await expect(heading(page, `Request #${n}`)).toBeVisible();
    await expect(text(page, `${T} Dishwasher does not drain`).first()).toBeVisible();
    await expect(text(page, 'Open')).toBeVisible();
    await expect(text(page, 'Appliance repair · posted 8 Dec 2026')).toBeVisible();
    await expect(text(page, 'Water stays in the drum after every wash cycle.')).toBeVisible();
    await expect(text(page, 'Njegoševa 24')).toBeVisible();
    await expect(text(page, 'Entrance 2, floor 3, apartment 12')).toBeVisible();
    await expect(text(page, 'Čubura, Vračar')).toBeVisible();
    await expect(text(page, 'Ring the bell marked Marković; the gate code is 1234.')).toBeVisible();
    // Back returns to My requests
    await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(heading(page, 'My requests')).toBeVisible();
  });

  test('AC2 bids newest first with name, rating, window, fees, note, time sent and status; no phone anywhere; withdrawn bids are absent', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} bids` });
    insertBid(id, JELENA, { hoursAgo: 4, fee: 1500, rate: 2500, note: null });
    insertBid(id, NIKOLA, { hoursAgo: 3, fee: 2000, rate: 2200, note: 'Spare pump in the van' });
    insertBid(id, MARKO, { hoursAgo: 1, status: 'Withdrawn' });
    await page.reload();
    await openFromList(page, `${T} bids`);
    await expect(heading(page, 'Bids (2)')).toBeVisible();
    await expect(text(page, 'Marko Jovanović')).toHaveCount(0);
    const body = await page.locator('body').innerText();
    const nikola = body.indexOf('Nikola Đorđević');
    const jelena = body.indexOf('Jelena Petrović');
    expect(nikola).toBeGreaterThan(-1);
    expect(nikola).toBeLessThan(jelena);
    await expect(text(page, 'Diagnostic fee 2,000 RSD').or(text(page, 'Diagnostic fee 2.000 RSD'))).toBeVisible();
    await expect(text(page, /^Hourly rate 2[.,]200 RSD$/)).toBeVisible();
    await expect(text(page, 'Spare pump in the van')).toBeVisible();
    await expect(text(page, 'No ratings yet')).toHaveCount(2);
    await expect(text(page, 'Sent 3 hours ago')).toBeVisible();
    await expect(text(page, 'Sent 4 hours ago')).toBeVisible();
    await expect(text(page, /^Arrives \w{3} \d+ \w{3}, \d\d:\d\d.\d\d:\d\d$/)).toHaveCount(2);
    expect(body).not.toMatch(/\+38160|null|undefined|NaN/);
    // the real responses hold no phone
    const mine = await api(page, 'GET', '/api/jobs/mine');
    const one = await api(page, 'GET', `/api/jobs/${id}`);
    for (const r of [mine, one]) expect(r.text).not.toMatch(/phone|\+3816000/i);
    expect(one.body.bids).toHaveLength(2);
    expect(one.body.bidCount).toBe(2);
  });

  test('AC2 accepted bid is labelled Hired and a rejected one Not selected; active has no label', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} labels`, status: 'Assigned' });
    insertBid(id, NIKOLA, { status: 'Accepted', hoursAgo: 2 });
    insertBid(id, JELENA, { status: 'Rejected', hoursAgo: 3 });
    insertBid(id, MARKO, { status: 'Active', hoursAgo: 5 });
    await page.reload();
    await openFromList(page, `${T} labels`);
    await expect(heading(page, 'Bids (3)')).toBeVisible();
    await expect(text(page, 'Hired')).toHaveCount(1);
    await expect(text(page, 'Not selected')).toHaveCount(1);
    await expect(text(page, 'Worker hired')).toBeVisible(); // job status badge
  });

  test('AC3 a request without entrance, floor, apartment, note or bids shows only what exists', async ({ page }) => {
    await newClient(page, C3);
    insertJob(C3, { title: `${T} bare` });
    await page.reload();
    await openFromList(page, `${T} bare`);
    await expect(text(page, 'Njegoševa 24')).toBeVisible();
    await expect(text(page, 'No bids yet')).toBeVisible();
    await expect(heading(page, 'Bids (0)')).toBeVisible();
    const body = await page.locator('body').innerText();
    expect(body).not.toMatch(/Entrance|[Ff]loor|[Aa]partment|null|undefined/);
  });

  test('AC4 deep link and reload load the same page; the browser Back button returns to the list', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} deep` });
    await page.goto(`/requests/${id}`);
    await expect(text(page, `${T} deep`).first()).toBeVisible();
    await page.reload();
    await expect(text(page, `${T} deep`).first()).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/home$/); // no history on a deep link: goes to My requests
    await expect(heading(page, 'My requests')).toBeVisible();
  });

  test("AC4 another client's request id, an unknown id and a malformed id show not found and nothing of the job", async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} secret title`, note: 'secret note 4321' });
    await page.evaluate(() => localStorage.clear());
    await signIn(page, PETAR, /\/home$/);
    for (const url of [`/requests/${id}`, '/requests/00000000-0000-4000-8000-00000000abcd', '/requests/not-an-id']) {
      await page.goto(url);
      await expect(text(page, "We couldn't find this request.")).toBeVisible();
      await expect(page.getByRole('button', { name: 'Back to My requests' }).filter({ visible: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
      const body = await page.locator('body').innerText();
      expect(body).not.toMatch(/secret|QA e04/);
    }
    await page.getByRole('button', { name: 'Back to My requests' }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/home$/);
    const res = await api(page, 'GET', `/api/jobs/${id}`);
    expect(res.status).toBe(404);
    expect(res.text).not.toMatch(/secret/);
  });

  test('AC5 a slow call shows the loading state; a failing call shows the error and Try again recovers', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} states` });
    let calls = 0;
    await page.route(`**/api/jobs/${id}`, async (route: Route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      calls++;
      if (calls === 1) {
        await new Promise((r) => setTimeout(r, 1200));
        return route.fulfill({ status: 500, headers: CORS, body: '' });
      }
      return route.fallback();
    });
    await page.goto(`/requests/${id}`);
    await expect(text(page, 'Loading the request')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(text(page, `${T} states`).first()).toBeVisible();
  });

  test('phone width and large font: long description and note wrap, no horizontal scroll, dark mode screenshot', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} long`, note: 'Note '.repeat(60) + 'Averyveryverylongwordwithoutanybreaksatallthatkeepsgoingforever'.repeat(2) });
    insertBid(id, NIKOLA, { note: 'Bid note '.repeat(60) });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`/requests/${id}`);
    await expect(text(page, `${T} long`).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    await page.screenshot({ path: 'e2e/artifacts/us-0062-detail-dark-phone.png', fullPage: true });
  });
});
