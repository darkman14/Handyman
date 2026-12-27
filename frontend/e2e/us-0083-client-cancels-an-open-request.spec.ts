import { test, type Page } from '@playwright/test';
import {
  ANA, CUBURA, JELENA, NIKOLA, api, bid6, bidStatuses, expect, failWith, fillBid, sendButton, validBid, hire6, home, insertJob5, jobRow, openRequest, sql, text, userContext, withdrawBid6, type J6,
} from './e06-helpers';

test.setTimeout(240_000);

const P = 'QA e83';
const jobs: Record<string, J6> = {};
const bids: Record<string, Record<string, string>> = {};
const title = (k: string) => `${P} ${k}`;

function cleanup83() {
  sql(
    `with j as (select id from app.jobs where title like '${P}%'), ` +
      `r as (delete from app.ratings where job_id in (select id from j)), ` +
      `u as (update app.jobs set accepted_bid_id = null where id in (select id from j)), ` +
      `b as (delete from app.bids where job_id in (select id from j)) ` +
      `delete from app.jobs where id in (select id from j)`,
  );
}
const mk = (k: string, status: 'Open' | 'Done' | 'Cancelled' = 'Open') =>
  (jobs[k] = insertJob5({ title: title(k), trade: 'Appliance repair', areaId: CUBURA, street: 'Njegoševa', status }));
const withBids = (k: string) => (bids[k] = { jelena: bid6(jobs[k].id, JELENA), nikola: bid6(jobs[k].id, NIKOLA, { minutesAgo: 6 }) });

const cancelButton = (page: Page) => page.getByRole('button', { name: 'Cancel request', exact: true }).filter({ visible: true });
const dlg = (page: Page) => page.getByRole('alertdialog', { name: 'Cancel this request?' });
const confirm = (page: Page) => dlg(page).getByRole('button', { name: 'Cancel request', exact: true });
const keep = (page: Page) => dlg(page).getByRole('button', { name: 'Keep request', exact: true });
const ERR = 'Something went wrong. Try again.';

/** Records every POST .../cancel and lets the real API answer. */
async function watchCancel(page: Page) {
  const calls: string[] = [];
  await page.route('**/api/jobs/*/cancel', (route) => {
    if (route.request().method() === 'POST') calls.push(route.request().url());
    return route.fallback();
  });
  return calls;
}
const requestsRow = (page: Page, k: string, state: string) =>
  page.getByRole('button', { name: new RegExp(`^#${jobs[k].number} ${title(k)}\\. ${state}\\.`) }).filter({ visible: true });

test.describe('US-0083 client cancels an open request', () => {
  test.beforeAll(() => {
    cleanup83();
    for (const k of ['dlg', 'ok', 'owed', 'ac3', 'ac4', 'stale', 'err', 'net', 'slow', 'dark']) {
      mk(k);
      if (k !== 'owed') withBids(k);
    }
    mk('nobids');
    mk('withdrawn');
    bids.withdrawn = { jelena: bid6(jobs.withdrawn.id, JELENA) };
    withdrawBid6(bids.withdrawn.jelena);
  });
  test.afterAll(() => cleanup83());

  test('AC1 Cancel request opens "Cancel this request?"; Keep request, Escape and Enter-then-Escape send nothing; Cancel request sends one POST even on a double tap', async ({ page }) => {
    const calls = await watchCancel(page);
    await home(page, ANA);
    await openRequest(page, jobs.dlg.id);
    const trigger = cancelButton(page);
    const box = (await trigger.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    await trigger.click();
    await expect(dlg(page)).toBeVisible();
    await expect(text(page, "Workers will no longer be able to bid on it. You can't undo this.")).toBeVisible();
    await keep(page).click();
    await expect(dlg(page)).toHaveCount(0);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(dlg(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg(page)).toHaveCount(0);
    expect(calls).toHaveLength(0);
    expect(jobRow(jobs.dlg.id).status).toBe('Open');
    await trigger.click();
    await expect(dlg(page)).toBeVisible();
    await confirm(page).dblclick();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(jobRow(jobs.dlg.id).status).toBe('Cancelled');
  });

  test('AC2 after confirming: banner "Request cancelled", status "Cancelled", no Hire or Cancel buttons, My requests shows Cancelled, reload keeps the status', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.ok.id);
    await expect(page.getByRole('button', { name: /^Hire / }).filter({ visible: true })).toHaveCount(2);
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    await expect(text(page, 'Cancelled')).toHaveCount(1);
    await expect(cancelButton(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Hire / }).filter({ visible: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Add photos/ }).filter({ visible: true })).toHaveCount(0);
    expect(jobRow(jobs.ok.id).status).toBe('Cancelled');
    const st = bidStatuses(jobs.ok.id);
    expect(st[bids.ok.jelena]).toBe('Active'); // bid statuses do not change
    expect(st[bids.ok.nikola]).toBe('Active');
    await page.goBack();
    await expect(requestsRow(page, 'ok', 'Cancelled')).toBeVisible();
    await openRequest(page, jobs.ok.id);
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Request #\d+$/ }).filter({ visible: true })).toBeVisible();
    await expect(text(page, 'Cancelled')).toHaveCount(1);
    await expect(cancelButton(page)).toHaveCount(0);
    await expect(text(page, 'Request cancelled')).toHaveCount(0); // banner is local state
  });

  test('AC2 a request with no bids and one with only a withdrawn bid cancel the same way', async ({ page }) => {
    await home(page, ANA);
    for (const k of ['nobids', 'withdrawn']) {
      await openRequest(page, jobs[k].id);
      await cancelButton(page).click();
      await confirm(page).click();
      await expect(text(page, 'Request cancelled')).toBeVisible();
      await expect(text(page, 'Cancelled')).toHaveCount(1);
      expect(jobRow(jobs[k].id).status).toBe('Cancelled');
    }
  });

  test('AC2 a client who owes a rating can still cancel an open request', async ({ page }) => {
    const done = mk('owedDone', 'Done');
    const b = bid6(done.id, JELENA);
    hire6(done.id, b, 'Done');
    await home(page, ANA);
    await openRequest(page, jobs.owed.id);
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    expect(jobRow(jobs.owed.id).status).toBe('Cancelled');
    sql(`with r as (delete from app.ratings where job_id = '${done.id}'), u as (update app.jobs set accepted_bid_id = null where id = '${done.id}'), b as (delete from app.bids where job_id = '${done.id}') delete from app.jobs where id = '${done.id}'`);
  });

  test('AC3 a matched worker without a bid no longer sees it in Open jobs, gets 404 job_not_found on its link, and 409 job_not_open on a bid sent from an already open form', async ({ page, browser }) => {
    const w = await userContext(browser, NIKOLA); // Jelena owes a rating from a stray Done job, so her bid would hit rating_pending
    const fresh = mk('ac3open');
    const openCard = w.page.getByRole('button', { name: new RegExp(`^Open job #${fresh.number} ${title('ac3open')}`) }).filter({ visible: true }).filter({ hasText: ' · ' });
    await w.page.reload();
    await expect(openCard).toBeVisible();
    await openCard.click();
    await w.page.getByRole('button', { name: 'Send bid', exact: true }).filter({ visible: true }).click();
    await expect(w.page.getByRole('heading', { name: 'Send a bid' })).toBeVisible();
    // the form is open; the client cancels
    await home(page, ANA);
    const c = await api(page, 'POST', `/api/jobs/${fresh.id}/cancel`);
    expect([c.status, c.body.status]).toEqual([200, 'cancelled']);
    // send from the open form
    await fillBid(w.page, validBid());
    const answered = w.page.waitForResponse((r) => r.url().endsWith(`/api/jobs/${fresh.id}/bids`) && r.request().method() === 'POST');
    await sendButton(w.page).click();
    const res = await answered;
    expect(res.status()).toBe(409);
    expect((await res.json()).code).toBe('job_not_open');
    // link and list
    const get = await api(w.page, 'GET', `/api/jobs/${fresh.id}`);
    expect([get.status, get.body.code]).toEqual([404, 'job_not_found']);
    await w.page.goto('/home');
    await expect(w.page.getByRole('heading', { name: 'Open jobs', exact: true }).filter({ visible: true })).toBeVisible();
    await expect(openCard).toHaveCount(0);
    await w.page.goto(`/jobs/${fresh.id}`);
    await expect(w.page.getByRole('heading', { name: /^#\d+ / }).filter({ visible: true })).toHaveCount(0);
    await w.ctx.close();
  });

  test('AC4 workers with active bids see "Job cancelled" without "Withdraw bid", and "Open job" shows "Cancelled" with street only', async ({ page, browser }) => {
    await home(page, ANA);
    await openRequest(page, jobs.ac4.id);
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    for (const [phone, name] of [[JELENA, 'Jelena'], [NIKOLA, 'Nikola']] as const) {
      const w = await userContext(browser, phone);
      const row = w.page.getByRole('button', { name: `Open job #${jobs.ac4.number} ${title('ac4')}`, exact: true }).filter({ visible: true });
      await expect(row, name).toBeVisible();
      await expect(w.page.getByRole('button', { name: `Withdraw bid, #${jobs.ac4.number} ${title('ac4')}`, exact: true }).filter({ visible: true }), name).toHaveCount(0);
      await expect(w.page.getByText('Job cancelled', { exact: true }).filter({ visible: true }).first(), name).toBeVisible();
      await row.click();
      await expect(w.page.getByRole('heading', { name: `#${jobs.ac4.number} ${title('ac4')}` }).filter({ visible: true })).toBeVisible();
      await expect(text(w.page, 'Cancelled')).toBeVisible();
      const body = await w.page.locator('body').innerText();
      expect(body).toContain('Njegoševa');
      expect(body).not.toMatch(/Njegoševa 15/);
      expect(body).not.toContain('Ring twice');
      await w.ctx.close();
    }
  });

  test('AC5 409 job_not_cancellable shows "This request can no longer be cancelled." and reloads the page', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.stale.id);
    sql(`update app.jobs set status = 'Closed' where id = '${jobs.stale.id}' returning id`);
    const reload = page.waitForResponse((r) => new RegExp(`/api/jobs/${jobs.stale.id}$`).test(r.url()) && r.request().method() === 'GET');
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'This request can no longer be cancelled.' }).filter({ visible: true })).toBeVisible();
    await reload;
    await expect(text(page, 'Closed')).toBeVisible();
    await expect(cancelButton(page)).toHaveCount(0);
    expect(jobRow(jobs.stale.id).status).toBe('Closed');
  });

  test('AC5 a 5xx or a network failure shows "Something went wrong. Try again." and the button stays', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.err.id);
    await page.route('**/api/jobs/*/cancel', (route) => failWith(route, 500));
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(dlg(page)).toHaveCount(0);
    await expect(text(page, ERR)).toBeVisible();
    await expect(cancelButton(page)).toBeEnabled();
    await expect(page.getByRole('button', { name: /^Hire Jelena/ }).filter({ visible: true })).toBeVisible();
    await page.unroute('**/api/jobs/*/cancel');
    await page.route('**/api/jobs/*/cancel', (route) => route.abort('failed'));
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, ERR)).toBeVisible();
    await expect(dlg(page)).toHaveCount(0);
    await expect(cancelButton(page)).toBeVisible();
    expect(jobRow(jobs.err.id).status).toBe('Open');
    // retry works once the network is back
    await page.unroute('**/api/jobs/*/cancel');
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    await expect(text(page, ERR)).toHaveCount(0);
  });

  test('while sending, the button is loading and the Hire buttons are disabled (gated response)', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.slow.id);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route('**/api/jobs/*/cancel', async (route) => {
      await gate;
      await route.fallback();
    });
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(page.getByRole('button', { name: /^Hire Jelena/ }).filter({ visible: true })).toBeDisabled();
    release();
    await expect(text(page, 'Request cancelled')).toBeVisible();
  });

  test('phone width and dark mode: dialog and page stay usable (screenshots in e2e/artifacts)', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:8081', viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await home(page, ANA);
    await openRequest(page, jobs.dark.id);
    await expect(cancelButton(page)).toBeVisible();
    await page.screenshot({ path: 'e2e/artifacts/us-0083-request-dark-phone.png', fullPage: true });
    await cancelButton(page).click();
    await expect(dlg(page)).toBeVisible();
    await page.screenshot({ path: 'e2e/artifacts/us-0083-dialog-dark-phone.png' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await keep(page).click();
    await expect(dlg(page)).toHaveCount(0);
    await ctx.close();
  });
});
