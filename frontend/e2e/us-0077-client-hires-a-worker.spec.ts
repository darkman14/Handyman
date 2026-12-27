import { test } from '@playwright/test';
import {
  ANA, JELENA, MARKO, NIKOLA, T6, W2, bid6, bidStatuses, cleanup6, confirmHire, dialog, expect, failWith, hire6, hireButton, home, job6, jobRow, json, notNow, openRequest,
  text, watchHire, withdrawBid6, type J6,
} from './e06-helpers';

test.setTimeout(180_000);

const P = '0077';
const jobs: Record<string, J6> = {};
const bids: Record<string, Record<string, string>> = {};

test.describe('US-0077 client hires a worker from the request page', () => {
  test.beforeAll(() => {
    cleanup6(P);
    const mk = (k: string, o: Parameters<typeof job6>[1] = {}) => (jobs[k] = job6(`${P} ${k}`, o));
    for (const k of ['view', 'dlg', 'ok', 'race1', 'race2', 'err', 'dark']) {
      mk(k);
      bids[k] = { jelena: bid6(jobs[k].id, JELENA, { minutesAgo: 5 }), nikola: bid6(jobs[k].id, NIKOLA, { minutesAgo: 6, ...(k === 'view' ? W2 : {}) }) };
    }
    bids.ok.marko = bid6(jobs.ok.id, MARKO, { status: 'Withdrawn' });
    bids.race2.marko = bid6(jobs.race2.id, MARKO, { minutesAgo: 7 });
    mk('assigned', { status: 'Assigned' });
    mk('done', { status: 'Done' });
    mk('closed', { status: 'Closed' });
    mk('cancelled', { status: 'Cancelled' });
    mk('nobids');
    bids.assigned = { jelena: bid6(jobs.assigned.id, JELENA, { minutesAgo: 5 }), nikola: bid6(jobs.assigned.id, NIKOLA, { minutesAgo: 6 }) };
    hire6(jobs.assigned.id, bids.assigned.jelena);
    bids.done = { jelena: bid6(jobs.done.id, JELENA) };
    hire6(jobs.done.id, bids.done.jelena, 'Done');
    bids.closed = { jelena: bid6(jobs.closed.id, JELENA, { status: 'Rejected' }) };
    bids.cancelled = { jelena: bid6(jobs.cancelled.id, JELENA, { status: 'Rejected' }) };
  });
  test.afterAll(() => cleanup6(P));

  test('AC1 each active bid card shows the comparison and a "Hire <first name>" button; two-day windows show both dates', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.view.id);
    await expect(page.getByRole('heading', { name: 'Bids (2)' }).filter({ visible: true })).toBeVisible();
    await expect(text(page, 'Jelena Petrović')).toBeVisible();
    await expect(text(page, 'Nikola Đorđević')).toBeVisible();
    await expect(text(page, 'No ratings yet').first()).toBeVisible();
    await expect(text(page, /^Arrives [^,]+, .+–.+$/)).toBeVisible(); // Jelena: one day
    await expect(text(page, /^Arrives [^,]+, .+ to [^,]+, .+$/)).toBeVisible(); // Nikola: both dates
    await expect(text(page, /^Diagnostic fee 1[.,]?500 RSD$/).first()).toBeVisible();
    await expect(text(page, /^Hourly rate 2[.,]?500 RSD$/).first()).toBeVisible();
    await expect(text(page, 'I bring spare parts.').first()).toBeVisible();
    await expect(text(page, /^Sent \d+ minutes ago$/)).toHaveCount(2);
    const jelena = hireButton(page, 'Jelena');
    const nikola = hireButton(page, 'Nikola');
    await expect(jelena).toBeVisible();
    await expect(nikola).toBeVisible();
    await expect(jelena).toHaveAccessibleName(/^Hire Jelena, arrives .+/); // label starts with the visible text
    await expect(jelena).toContainText('Hire Jelena');
    const box = (await jelena.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    // nothing was hired
    expect(jobRow(jobs.view.id).status).toBe('Open');
  });

  test('AC2 dialog asks first; Not now and Escape send nothing; Hire sends one POST with the bid id even on a double tap', async ({ page }) => {
    const calls = await watchHire(page);
    await home(page, ANA);
    await openRequest(page, jobs.dlg.id);
    await hireButton(page, 'Jelena').click();
    await expect(dialog(page, 'Jelena')).toBeVisible();
    await expect(text(page, "Jelena will see your full address and phone number. The other workers will see they weren't selected.")).toBeVisible();
    await notNow(page).click();
    await expect(dialog(page, 'Jelena')).toHaveCount(0);
    // keyboard: focus the button, Enter opens, Escape closes
    await hireButton(page, 'Nikola').focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page, 'Nikola')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page, 'Nikola')).toHaveCount(0);
    expect(calls).toHaveLength(0);
    expect(jobRow(jobs.dlg.id).status).toBe('Open');
    // confirm with a double tap
    await hireButton(page, 'Jelena').click();
    await expect(dialog(page, 'Jelena')).toBeVisible();
    await confirmHire(page).dblclick();
    await expect(text(page, 'You hired Jelena.')).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0].body!)).toEqual({ bidId: bids.dlg.jelena });
    expect(jobRow(jobs.dlg.id).accepted_bid_id).toBe(bids.dlg.jelena);
  });

  test('AC3 after the hire: banner, "Worker hired", Hired / Not selected, no hire buttons, My requests shows Worker hired with the same bid count, reload keeps it', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.ok.id);
    await expect(page.getByRole('heading', { name: 'Bids (2)' }).filter({ visible: true })).toBeVisible();
    await hireButton(page, 'Jelena').click();
    await confirmHire(page).click();
    await expect(text(page, 'You hired Jelena.')).toBeVisible();
    await expect(text(page, 'Worker hired')).toBeVisible();
    await expect(text(page, 'Hired')).toHaveCount(1);
    await expect(text(page, 'Not selected')).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Hire / }).filter({ visible: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Bids (2)' }).filter({ visible: true })).toBeVisible();
    const st = bidStatuses(jobs.ok.id);
    expect(st[bids.ok.jelena]).toBe('Accepted');
    expect(st[bids.ok.nikola]).toBe('Rejected');
    expect(st[bids.ok.marko]).toBe('Withdrawn');
    // My requests
    await page.goBack();
    await expect(page.getByRole('button', { name: new RegExp(`^#${jobs.ok.number} ${T6} ${P} ok\\. Worker hired\\. 2 bids$`) }).filter({ visible: true })).toBeVisible();
    // reload of the request page
    await openRequest(page, jobs.ok.id);
    await page.reload();
    await expect(text(page, 'Worker hired')).toBeVisible();
    await expect(text(page, 'Hired')).toHaveCount(1);
  });

  test('AC4 another device hired first: "This request is no longer open." and the page reloads to the hired state', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.race1.id);
    await hireButton(page, 'Nikola').click();
    await expect(dialog(page, 'Nikola')).toBeVisible();
    hire6(jobs.race1.id, bids.race1.jelena); // the other device wins
    await confirmHire(page).click();
    await expect(text(page, 'This request is no longer open.')).toBeVisible();
    await expect(text(page, 'Worker hired')).toBeVisible(); // the reload
    await expect(page.getByRole('button', { name: /^Hire / }).filter({ visible: true })).toHaveCount(0);
    expect(jobRow(jobs.race1.id).accepted_bid_id).toBe(bids.race1.jelena);
  });

  test('AC4 the worker withdrew meanwhile: "This worker is no longer available.", the bid disappears and the other hire buttons stay', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.race2.id);
    await expect(page.getByRole('heading', { name: 'Bids (3)' }).filter({ visible: true })).toBeVisible();
    await hireButton(page, 'Nikola').click();
    await expect(dialog(page, 'Nikola')).toBeVisible();
    withdrawBid6(bids.race2.nikola);
    await confirmHire(page).click();
    await expect(text(page, 'This worker is no longer available.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Bids (2)' }).filter({ visible: true })).toBeVisible();
    await expect(text(page, 'Nikola Đorđević')).toHaveCount(0);
    await expect(hireButton(page, 'Jelena')).toBeVisible();
    await expect(hireButton(page, 'Marko')).toBeVisible();
    expect(jobRow(jobs.race2.id).status).toBe('Open');
  });

  test('AC4 a 404 bid_not_found answer gives the same worker-gone message', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.dark.id);
    await page.route('**/api/jobs/*/hire', (route) => failWith(route, 404, 'bid_not_found'));
    await hireButton(page, 'Jelena').click();
    await confirmHire(page).click();
    await expect(text(page, 'This worker is no longer available.')).toBeVisible();
    await expect(hireButton(page, 'Nikola')).toBeVisible();
  });

  test('AC5 no hire button on Assigned, Done, Closed, Cancelled jobs and on an Open job without bids', async ({ page }) => {
    await home(page, ANA);
    for (const k of ['assigned', 'done', 'closed', 'cancelled', 'nobids']) {
      await openRequest(page, jobs[k].id);
      await expect(page.getByRole('heading', { name: /^Bids \(\d\)$/ }).filter({ visible: true })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Hire / }).filter({ visible: true }), k).toHaveCount(0);
    }
    await expect(text(page, 'No bids yet').first()).toBeVisible();
  });

  test('AC5 a 5xx on hire closes the dialog, shows "Something went wrong. Try again." and keeps the buttons', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.err.id);
    await page.route('**/api/jobs/*/hire', (route) => failWith(route, 500));
    await hireButton(page, 'Jelena').click();
    await confirmHire(page).click();
    await expect(dialog(page, 'Jelena')).toHaveCount(0);
    await expect(text(page, 'Something went wrong. Try again.')).toBeVisible();
    await expect(hireButton(page, 'Jelena')).toBeVisible();
    await expect(hireButton(page, 'Nikola')).toBeVisible();
    expect(jobRow(jobs.err.id).status).toBe('Open');
  });

  test('AC5 a network failure on hire behaves the same', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.err.id);
    await page.route('**/api/jobs/*/hire', (route) => route.abort('failed'));
    await hireButton(page, 'Nikola').click();
    await confirmHire(page).click();
    await expect(text(page, 'Something went wrong. Try again.')).toBeVisible();
    await expect(hireButton(page, 'Nikola')).toBeVisible();
  });

  test('phone width and dark mode: dialog and buttons stay usable (screenshots in e2e/artifacts)', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:8081', viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await home(page, ANA);
    await openRequest(page, jobs.dark.id);
    await expect(hireButton(page, 'Jelena')).toBeVisible();
    await page.screenshot({ path: 'e2e/artifacts/us-0077-request-dark-phone.png', fullPage: true });
    await hireButton(page, 'Jelena').click();
    await expect(dialog(page, 'Jelena')).toBeVisible();
    await page.screenshot({ path: 'e2e/artifacts/us-0077-dialog-dark-phone.png' });
    const hasHorizontalScroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(hasHorizontalScroll).toBe(false);
    await notNow(page).click();
    await ctx.close();
  });
});
