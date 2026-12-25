import { test, type Page } from '@playwright/test';
import { api } from './e04-helpers';
import { type Job5,
  ANA, CUBURA, JELENA, MARKO, NIKOLA, STEFAN, TITLE, bidCount, bidRows, cleanup5, expect, failWith, hire, home, insertBid5, insertJob5, openRow, sectionHeading, setStatus,
  BEZANIJSKA_KOSA,
} from './e05-helpers';

test.setTimeout(180_000);
test.describe.configure({ mode: 'serial' });

const T = `${TITLE} 0076`;
const withdrawButton = (page: Page, n: number, title: string) => page.getByRole('button', { name: `Withdraw bid, #${n} ${title}`, exact: true }).filter({ visible: true });
const confirmButton = (page: Page) => page.getByRole('button', { name: 'Withdraw', exact: true }).filter({ visible: true });
const keepButton = (page: Page) => page.getByRole('button', { name: 'Keep bid', exact: true }).filter({ visible: true });

type J = { id: string; number: number };
const jobs: Record<string, J> = {};
const bids: Record<string, string> = {};

test.describe('US-0076 worker withdraws a bid', () => {
  test.beforeAll(() => {
    cleanup5();
    const mk = (k: string, o: Omit<Job5, 'title'>) => (jobs[k] = insertJob5({ title: `${T} ${k}`, trade: 'Plumbing', areaId: CUBURA, ...o }));
    mk('main', {});
    bids.main = insertBid5(jobs.main.id, NIKOLA, { minutesAgo: 3 });
    insertBid5(jobs.main.id, JELENA, { minutesAgo: 4 });
    mk('stale', {});
    bids.stale = insertBid5(jobs.stale.id, NIKOLA, { minutesAgo: 2 });
    mk('assigned', { status: 'Assigned' });
    bids.assigned = insertBid5(jobs.assigned.id, NIKOLA, { minutesAgo: 6 });
    hire(jobs.assigned.id, bids.assigned, 'Assigned');
    mk('cancelled', { status: 'Cancelled' });
    bids.cancelled = insertBid5(jobs.cancelled.id, NIKOLA, { minutesAgo: 7 });
    mk('already', {});
    bids.already = insertBid5(jobs.already.id, NIKOLA, { status: 'Withdrawn', minutesAgo: 8 });
    mk('marko', { trade: 'Electrical', areaId: BEZANIJSKA_KOSA });
    bids.marko = insertBid5(jobs.marko.id, MARKO, { minutesAgo: 9 });
    mk('pending', { trade: 'Painting' });
    bids.pending = insertBid5(jobs.pending.id, STEFAN, { minutesAgo: 10 });
  });
  test.afterAll(() => cleanup5());

  test('AC1 Withdraw bid asks first; Keep bid and Escape send nothing; Withdraw sends DELETE 204, shows "Withdrawn" and "Bid withdrawn"', async ({ page }) => {
    let deletes = 0;
    await page.route('**/api/bids/*', (route) => {
      if (route.request().method() === 'DELETE') deletes++;
      return route.fallback();
    });
    await home(page, NIKOLA);
    const w = withdrawButton(page, jobs.main.number, `${T} main`);
    await expect(w).toBeVisible();
    await expect(w).toContainText('Withdraw bid'); // accessible name starts with the visible text
    await w.click();
    const dialog = page.getByRole('alertdialog', { name: 'Withdraw your bid?' });
    await expect(dialog).toBeVisible();
    await expect(page.getByText("The client won't see it any more, and you can't send another bid for this job.")).toBeVisible();
    await keepButton(page).click();
    await expect(dialog).toHaveCount(0);
    await w.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(deletes).toBe(0);
    expect(bidRows(jobs.main.id).some((b) => b.status === 'Withdrawn')).toBe(false);
    await w.click();
    const del = page.waitForResponse((r) => r.url().includes(`/api/bids/${bids.main}`) && r.request().method() === 'DELETE');
    await confirmButton(page).click();
    expect((await del).status()).toBe(204);
    await expect(page.getByText('Bid withdrawn', { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(withdrawButton(page, jobs.main.number, `${T} main`)).toHaveCount(0);
    await expect(page.getByText('Withdrawn', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    expect(deletes).toBe(1);
  });

  test('AC1 keyboard only: the button and dialog buttons are reachable and Enter activates them', async ({ page }) => {
    await home(page, NIKOLA);
    const w = withdrawButton(page, jobs.stale.number, `${T} stale`);
    await w.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alertdialog', { name: 'Withdraw your bid?' })).toBeVisible();
    await confirmButton(page).focus();
    await expect(confirmButton(page)).toBeFocused();
    await keepButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(bidRows(jobs.stale.id)[0].status).toBe('Active');
  });

  test('AC2 the client no longer sees the withdrawn bid and the count drops; the job stays out of Open jobs; a new bid is 409 already_bid', async ({ page, browser }) => {
    const ctx = await browser.newContext();
    const ana = await ctx.newPage();
    await home(ana, ANA);
    const row = ana.getByRole('button', { name: new RegExp(`^#${jobs.main.number} ${T} main\\. Open\\. 1 bid$`) }).filter({ visible: true });
    await expect(row).toBeVisible();
    await row.click();
    await expect(ana.getByText('Jelena Petrović').filter({ visible: true })).toBeVisible();
    await expect(ana.getByText('Nikola Đorđević')).toHaveCount(0);
    await ctx.close();
    await home(page, NIKOLA);
    await expect(openRow(page, `${T} main`)).toHaveCount(0);
    const s = new Date(Date.now() + 86_400_000);
    const r = await api(page, 'POST', `/api/jobs/${jobs.main.id}/bids`, {
      arrivalWindowStart: s.toISOString(), arrivalWindowEnd: new Date(s.getTime() + 3_600_000).toISOString(), diagnosticFee: 1, hourlyRate: 1, note: null,
    });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('already_bid');
  });

  test('AC3 no button on Assigned, Cancelled or Withdrawn rows; DELETE is 409 job_not_open / bid_not_active; a stale button shows "This bid can no longer be withdrawn."', async ({ page }) => {
    await home(page, NIKOLA);
    for (const k of ['assigned', 'cancelled', 'already']) await expect(withdrawButton(page, jobs[k].number, `${T} ${k}`)).toHaveCount(0);
    await expect(page.getByText('Job cancelled', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    const a = await api(page, 'DELETE', `/api/bids/${bids.assigned}`);
    expect([a.status, a.body.code]).toEqual([409, 'job_not_open']);
    const c = await api(page, 'DELETE', `/api/bids/${bids.cancelled}`);
    expect([c.status, c.body.code]).toEqual([409, 'job_not_open']);
    const w = await api(page, 'DELETE', `/api/bids/${bids.already}`);
    expect([w.status, w.body.code]).toEqual([409, 'bid_not_active']);
    // the button is visible, then the job is cancelled behind the app's back
    const stale = withdrawButton(page, jobs.stale.number, `${T} stale`);
    await expect(stale).toBeVisible();
    setStatus(jobs.stale.id, 'Cancelled');
    await stale.click();
    await confirmButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'This bid can no longer be withdrawn.' }).filter({ visible: true })).toBeVisible();
    await expect(stale).toHaveCount(0); // the list refreshed
    expect(bidRows(jobs.stale.id)[0].status).toBe('Active');
  });

  test('AC4 an unknown, malformed or another worker\'s bid is 404 bid_not_found and stays unchanged', async ({ page }) => {
    await home(page, NIKOLA);
    for (const id of [bids.marko, '00000000-0000-4000-8000-000000000000', 'not-a-guid']) {
      const r = await api(page, 'DELETE', `/api/bids/${id}`);
      expect(r.status, id).toBe(404);
    }
    expect((await api(page, 'DELETE', `/api/bids/${bids.marko}`)).body.code).toBe('bid_not_found');
    expect(bidRows(jobs.marko.id)[0].status).toBe('Active');
  });

  test('AC5 a pending worker can withdraw an active bid in the app', async ({ page }) => {
    await home(page, STEFAN);
    await expect(sectionHeading(page, 'Open jobs')).toHaveCount(0);
    const w = withdrawButton(page, jobs.pending.number, `${T} pending`);
    await expect(w).toBeVisible();
    await w.click();
    await confirmButton(page).click();
    await expect(page.getByText('Bid withdrawn', { exact: true }).filter({ visible: true })).toBeVisible();
    expect(bidRows(jobs.pending.id)[0].status).toBe('Withdrawn');
  });

  test('a failed withdraw shows the error and keeps the button; a double tap on Withdraw sends one request', async ({ page }) => {
    let deletes = 0;
    let fail = true;
    await page.route('**/api/bids/*', async (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      deletes++;
      if (fail) return failWith(route, 500);
      await new Promise((r) => setTimeout(r, 400));
      return route.fallback();
    });
    await home(page, MARKO);
    const w = withdrawButton(page, jobs.marko.number, `${T} marko`);
    await w.click();
    await confirmButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Something went wrong. Try again.' }).filter({ visible: true })).toBeVisible();
    await expect(w).toBeVisible();
    fail = false;
    await w.click();
    await confirmButton(page).dblclick().catch(() => undefined);
    await expect(page.getByText('Bid withdrawn', { exact: true }).filter({ visible: true })).toBeVisible();
    expect(deletes).toBe(2);
  });
});
