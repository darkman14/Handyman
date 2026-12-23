import { test } from '@playwright/test';
import { api } from './e04-helpers';
import {
  CUBURA, IVANA, JELENA, MARKO, NIKOLA, PETAR, TITLE, bidCount, cleanup5, expect, field, fillBid, hire, home, insertBid5, insertJob5, openBidForm, openRow, rate, sectionHeading,
  sendButton, validBid,
} from './e05-helpers';

test.setTimeout(180_000);
test.describe.configure({ mode: 'serial' });

const T = `${TITLE} 0074`;
const GATE = 'Rate your finished job before sending a new bid.';
const body = () => {
  const s = new Date(Date.now() + 86_400_000);
  return { arrivalWindowStart: s.toISOString(), arrivalWindowEnd: new Date(s.getTime() + 2 * 3_600_000).toISOString(), diagnosticFee: 100, hourlyRate: 200, note: null };
};

const jobs: Record<string, { id: string; number: number }> = {};

test.describe('US-0074 worker who owes a rating cannot bid', () => {
  test.beforeAll(() => {
    cleanup5();
    // Jelena's unrated Done job (Ivana's) and the open jobs she could bid on
    const done = insertJob5({ title: `${T} done`, client: IVANA, trade: 'Appliance repair', areaId: CUBURA, status: 'Done' });
    hire(done.id, insertBid5(done.id, JELENA));
    jobs.open = insertJob5({ title: `${T} open appliance`, client: PETAR, trade: 'Appliance repair', areaId: CUBURA });
    jobs.mine = insertJob5({ title: `${T} withdraw me`, client: PETAR, trade: 'Appliance repair', areaId: CUBURA });
    insertBid5(jobs.mine.id, JELENA);
    // Nikola: one Done job he rated himself (client has not rated), one Assigned job; both leave him free to bid
    const nDone = insertJob5({ title: `${T} nikola done`, client: IVANA, trade: 'Plumbing', areaId: CUBURA, status: 'Done' });
    hire(nDone.id, insertBid5(nDone.id, NIKOLA));
    rate(nDone.id, NIKOLA, IVANA);
    const nAssigned = insertJob5({ title: `${T} nikola assigned`, client: IVANA, trade: 'Plumbing', areaId: CUBURA, status: 'Assigned' });
    hire(nAssigned.id, insertBid5(nAssigned.id, NIKOLA), 'Assigned');
    jobs.nikola = insertJob5({ title: `${T} nikola free`, client: PETAR, trade: 'Plumbing', areaId: CUBURA });
    jobs.marko = insertJob5({ title: `${T} marko free` });
  });
  test.afterAll(() => cleanup5());

  test('AC1 a gated worker taps Send bid and sees the rating message near the button with the typed values kept; no bid is created', async ({ page }) => {
    await home(page, JELENA);
    await openBidForm(page, `${T} open appliance`);
    await fillBid(page, validBid());
    const post = page.waitForResponse((r) => r.url().includes(`/api/jobs/${jobs.open.id}/bids`) && r.request().method() === 'POST');
    await sendButton(page).click();
    const res = await post;
    expect(res.status()).toBe(409);
    expect((await res.json()).code).toBe('rating_pending');
    await expect(page.getByRole('alert').filter({ hasText: GATE }).filter({ visible: true })).toBeVisible();
    await expect(field(page, 'Diagnostic fee (RSD)')).toHaveValue('1500');
    await expect(field(page, 'Note (optional)')).toHaveValue('I bring spare switches');
    await expect(page).toHaveURL(/\/bid$/);
    expect(bidCount(jobs.open.id)).toBe(0);
  });

  test('AC2 a body without fees from a gated worker is still 409 rating_pending, not 400', async ({ page }) => {
    await home(page, JELENA);
    const r = await api(page, 'POST', `/api/jobs/${jobs.open.id}/bids`, { note: 'no window, no fees' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('rating_pending');
    const empty = await api(page, 'POST', `/api/jobs/${jobs.open.id}/bids`, {});
    expect(empty.status).toBe(409);
    expect(bidCount(jobs.open.id)).toBe(0);
  });

  test('AC3 a worker whose only Done job carries their own rating can bid (201)', async ({ page }) => {
    await home(page, NIKOLA);
    await openBidForm(page, `${T} nikola free`);
    await fillBid(page, validBid());
    await sendButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByText('Bid sent', { exact: true }).filter({ visible: true })).toBeVisible();
    expect(bidCount(jobs.nikola.id)).toBe(1);
  });

  test('AC4 a worker with no hired jobs can bid (201); Assigned jobs never gate', async ({ page }) => {
    await home(page, MARKO);
    await openBidForm(page, `${T} marko free`);
    await fillBid(page, validBid());
    await sendButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByText('Bid sent', { exact: true }).filter({ visible: true })).toBeVisible();
    expect(bidCount(jobs.marko.id)).toBe(1);
    // Nikola's Assigned job did not gate him: covered by AC3 (he also has an Assigned hired job)
  });

  test('AC5 a gated worker still sees Open jobs and My bids and can withdraw', async ({ page }) => {
    await home(page, JELENA);
    await expect(sectionHeading(page, 'Open jobs')).toBeVisible();
    await expect(openRow(page, `${T} open appliance`)).toBeVisible();
    await expect(sectionHeading(page, 'My bids')).toBeVisible();
    await expect(page.getByText('Hired', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    const w = page.getByRole('button', { name: new RegExp(`^Withdraw bid, #${jobs.mine.number} ${T} withdraw me`) }).filter({ visible: true });
    await expect(w).toBeVisible();
    await w.click();
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await expect(page.getByText('Bid withdrawn', { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Withdrawn', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  });

  test('AC2 a wrongly typed body from a gated worker is still 409 rating_pending, not 400 (BUG-0073)', async ({ page }) => {
    await home(page, JELENA);
    for (const patch of [{ diagnosticFee: 'x' }, { hourlyRate: 1.5 }, { diagnosticFee: null, arrivalWindowStart: 'tomorrow' }]) {
      const r = await api(page, 'POST', `/api/jobs/${jobs.open.id}/bids`, { ...body(), ...patch });
      expect([r.status, r.body.code], JSON.stringify(patch)).toEqual([409, 'rating_pending']);
    }
    expect(bidCount(jobs.open.id)).toBe(0);
  });
});
