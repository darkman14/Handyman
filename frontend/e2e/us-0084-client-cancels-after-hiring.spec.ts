import { test, type Page } from '@playwright/test';
import {
  ANA, CUBURA, JELENA, MARKO, NIKOLA, SECRET_KEYS, api, bid6, bidStatuses, callButton, expect, failWith, hire6, home, insertJob5, insertBid5, jobRow, nextJobJson, openRequest, sql, text, userContext, type J6,
} from './e06-helpers';
import { areaIdByName, tradeIdByName } from './e03-helpers';

test.setTimeout(240_000);

const P = 'QA e84';
const jobs: Record<string, J6> = {};
const bids: Record<string, Record<string, string>> = {};
const title = (k: string) => `${P} ${k}`;
const ERR = 'Something went wrong. Try again.';

function cleanup84() {
  sql(
    `with j as (select id from app.jobs where title like '${P}%'), ` +
      `r as (delete from app.ratings where job_id in (select id from j)), ` +
      `p as (delete from app.job_photos where job_id in (select id from j)), ` +
      `u as (update app.jobs set accepted_bid_id = null where id in (select id from j)), ` +
      `b as (delete from app.bids where job_id in (select id from j)) ` +
      `delete from app.jobs where id in (select id from j)`,
  );
}
/** Assigned job: Jelena hired, Nikola rejected. */
function mkAssigned(k: string) {
  jobs[k] = insertJob5({ title: title(k), trade: 'Appliance repair', areaId: CUBURA, street: 'Njegoševa', status: 'Open' });
  bids[k] = { jelena: bid6(jobs[k].id, JELENA, { minutesAgo: 5 }), nikola: bid6(jobs[k].id, NIKOLA, { minutesAgo: 6 }) };
  hire6(jobs[k].id, bids[k].jelena);
}
const cancelButton = (page: Page) => page.getByRole('button', { name: 'Cancel request', exact: true }).filter({ visible: true });
const dlg = (page: Page) => page.getByRole('alertdialog', { name: 'Cancel this request?' });
const confirm = (page: Page) => dlg(page).getByRole('button', { name: 'Cancel request', exact: true });
const keep = (page: Page) => dlg(page).getByRole('button', { name: 'Keep request', exact: true });
const BODY = "Jelena will no longer see your address and phone number. If they are already on the way, call them first. You can't undo this.";
async function watchCancel(page: Page) {
  const calls: string[] = [];
  await page.route('**/api/jobs/*/cancel', (route) => {
    if (route.request().method() === 'POST') calls.push(route.request().url());
    return route.fallback();
  });
  return calls;
}
const keysDeep = (o: unknown, acc: string[] = []): string[] => {
  if (Array.isArray(o)) o.forEach((v) => keysDeep(v, acc));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) (acc.push(k), keysDeep(v, acc));
  return acc;
};
const myBidsOpen = (page: Page, k: string) => page.getByRole('button', { name: `Open job #${jobs[k].number} ${title(k)}`, exact: true }).filter({ visible: true });
const heading = (page: Page, k: string) => page.getByRole('heading', { name: `#${jobs[k].number} ${title(k)}` }).filter({ visible: true });

test.describe('US-0084 client cancels after hiring a worker', () => {
  test.beforeAll(() => {
    cleanup84();
    for (const k of ['dlg', 'ok', 'ac2', 'ac4', 'live', 'stale', 'stale2', 'err', 'slow', 'dark']) mkAssigned(k);
  });
  test.afterAll(() => cleanup84());

  test('AC1 on an Assigned job "Cancel request" opens the dialog with Jelena\'s text; Keep and Escape send nothing; confirm sends one POST (double tap) and shows "Request cancelled" and "Cancelled"', async ({ page }) => {
    const calls = await watchCancel(page);
    await home(page, ANA);
    await openRequest(page, jobs.dlg.id);
    await expect(text(page, 'Worker hired')).toBeVisible();
    const trigger = cancelButton(page);
    await trigger.click();
    await expect(dlg(page)).toBeVisible();
    await expect(text(page, BODY)).toBeVisible();
    await keep(page).click();
    await expect(dlg(page)).toHaveCount(0);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(dlg(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg(page)).toHaveCount(0);
    expect(calls).toHaveLength(0);
    expect(jobRow(jobs.dlg.id).status).toBe('Assigned');
    await trigger.click();
    await confirm(page).dblclick();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    await expect(text(page, 'Cancelled')).toHaveCount(1);
    await expect(text(page, 'You cancelled this request.')).toBeVisible();
    await expect(cancelButton(page)).toHaveCount(0);
    expect(calls).toHaveLength(1);
    expect(jobRow(jobs.dlg.id).status).toBe('Cancelled');
  });

  test('AC1 the API answers 200 with the cancelled client job', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.ok.id);
    const answered = page.waitForResponse((r) => r.url().endsWith(`/api/jobs/${jobs.ok.id}/cancel`) && r.request().method() === 'POST');
    await cancelButton(page).click();
    await confirm(page).click();
    const res = await answered;
    expect(res.status()).toBe(200);
    expect((await res.json()).status).toBe('cancelled');
    await expect(text(page, 'Request cancelled')).toBeVisible();
  });

  test('AC2 Jelena: JSON without address-detail, client name or phone keys; page shows Cancelled, street only, no "Call Ana"; open page then refresh drops cached values', async ({ page, browser }) => {
    const w = await userContext(browser, JELENA);
    try {
      // worker page open before the cancel
      await w.page.goto(`/jobs/${jobs.ac2.id}`);
      await expect(text(w.page, 'Njegoševa 15')).toBeVisible();
      await expect(callButton(w.page, 'Ana')).toBeVisible();
      await home(page, ANA);
      await openRequest(page, jobs.ac2.id);
      await cancelButton(page).click();
      await confirm(page).click();
      await expect(text(page, 'Request cancelled')).toBeVisible();
      // refresh
      const got = nextJobJson(w.page, jobs.ac2.id);
      await w.page.reload();
      const r = await got;
      expect(r.status).toBe(200);
      expect(r.json.status).toBe('cancelled');
      expect(keysDeep(r.json).filter((k) => SECRET_KEYS.includes(k))).toEqual([]);
      expect(r.text).not.toMatch(/Ring twice|Ana Marković|\+3816000002/);
      await expect(heading(w.page, 'ac2')).toBeVisible();
      await expect(text(w.page, 'Cancelled')).toBeVisible();
      await expect(text(w.page, 'Njegoševa')).toBeVisible();
      await expect(text(w.page, /Njegoševa 15|Entrance|Client:|Ring twice|\+381 60 000 0201/, false)).toHaveCount(0);
      await expect(callButton(w.page, 'Ana')).toHaveCount(0);
      await expect(text(w.page, 'The client cancelled this job.')).toBeVisible();
      await expect(w.page.getByRole('button', { name: 'Cancel job', exact: true }).filter({ visible: true })).toHaveCount(0);
    } finally {
      await w.ctx.close();
    }
  });

  test('AC3 Ana: no phone on Jelena\'s bid (JSON and screen), no "Call Jelena", her own full address is still shown, My requests shows Cancelled', async ({ page }) => {
    await home(page, ANA);
    const got = nextJobJson(page, jobs.ac2.id);
    await openRequest(page, jobs.ac2.id);
    const r = await got;
    expect(r.json.status).toBe('cancelled');
    expect(r.json.houseNumber).toBe('15');
    expect(r.json.addressNote).toBe('Ring twice');
    expect(keysDeep(r.json.bids).filter((k) => /phone/i.test(k))).toEqual([]);
    expect(r.text).not.toMatch(/\+3816000001/);
    await expect(callButton(page, 'Jelena')).toHaveCount(0);
    await expect(text(page, /\+381 60 000 0102/, false)).toHaveCount(0);
    await expect(text(page, /Njegoševa 15/, false).first()).toBeVisible();
    await page.goto('/home');
    await expect(
      page.getByRole('button', { name: new RegExp(`^#${jobs.ac2.number} ${title('ac2')}\\. Cancelled\\.`) }).filter({ visible: true }),
    ).toBeVisible();
  });

  test('AC4 My bids: Jelena\'s accepted bid reads "Job cancelled", Nikola\'s rejected bid still reads "Not selected"; statuses in the DB are unchanged', async ({ page, browser }) => {
    await home(page, ANA);
    await openRequest(page, jobs.ac4.id);
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    const st = bidStatuses(jobs.ac4.id);
    expect(st[bids.ac4.jelena]).toBe('Accepted');
    expect(st[bids.ac4.nikola]).toBe('Rejected');
    const j = await userContext(browser, JELENA);
    try {
      await expect(myBidsOpen(j.page, 'ac4')).toBeVisible();
      const card = j.page.getByRole('button', { name: `Open job #${jobs.ac4.number} ${title('ac4')}`, exact: true }).filter({ visible: true });
      await expect(card.locator('xpath=..').getByText('Job cancelled', { exact: true }).filter({ visible: true }).first()).toBeVisible();
      await expect(card.locator('xpath=..').getByText('Hired', { exact: true })).toHaveCount(0);
      await myBidsOpen(j.page, 'ac4').click();
      await expect(heading(j.page, 'ac4')).toBeVisible();
      await expect(text(j.page, 'Job cancelled')).toBeVisible(); // the "Your bid" badge uses the same label
      await expect(text(j.page, "You're hired")).toHaveCount(0);
    } finally {
      await j.ctx.close();
    }
    const n = await userContext(browser, NIKOLA);
    try {
      const got = nextJobJson(n.page, jobs.ac4.id);
      await myBidsOpen(n.page, 'ac4').click();
      const r = await got;
      expect(keysDeep(r.json).filter((k) => SECRET_KEYS.includes(k))).toEqual([]);
      expect(r.json.cancelledBy).toBeUndefined();
      expect(r.text).not.toMatch(/cancelledBy|Jelena|Ring twice/);
      await expect(heading(n.page, 'ac4')).toBeVisible();
      await expect(text(n.page, 'Cancelled')).toBeVisible();
      await expect(text(n.page, 'Not selected')).toBeVisible();
      await expect(text(n.page, /cancelled this job|You cancelled/, false)).toHaveCount(0);
    } finally {
      await n.ctx.close();
    }
  });

  test('AC5 after the cancel Ana can post a new request and the hired worker can bid elsewhere (no rating_pending)', async ({ page, browser }) => {
    // Marko is hired on an Electrical job in Bezanijska kosa (his own area); he has no Done job
    const mj = insertJob5({ title: title('ac5 hired'), status: 'Open' });
    const mb = insertBid5(mj.id, MARKO, { start: '2027-03-10T11:00:00Z', end: '2027-03-10T13:00:00Z' });
    hire6(mj.id, mb);
    const other = insertJob5({ title: title('ac5 other'), status: 'Open' });
    await home(page, ANA);
    await openRequest(page, mj.id);
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    const post = await api(page, 'POST', '/api/jobs', {
      tradeId: tradeIdByName('Plumbing'), title: title('ac5 posted'), description: 'A valid description of a problem.', areaId: areaIdByName('Čubura'), street: 'Njegoševa', houseNumber: '1',
    });
    expect([post.status, post.body.code]).toEqual([201, undefined]);
    const m = await userContext(browser, MARKO);
    try {
      const start = Date.now() + 2 * 86_400_000;
      const bid = await api(m.page, 'POST', `/api/jobs/${other.id}/bids`, {
        arrivalWindowStart: new Date(start).toISOString(), arrivalWindowEnd: new Date(start + 7_200_000).toISOString(), diagnosticFee: 100, hourlyRate: 200, note: null,
      });
      expect(bid.status, bid.text).toBe(201);
    } finally {
      await m.ctx.close();
    }
  });

  test('stale: the job was finished first (409 job_not_cancellable) shows "This request can no longer be cancelled." and reloads to the real status', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.stale.id);
    sql(`update app.jobs set status = 'Done', finished_at = now() where id = '${jobs.stale.id}' returning id`);
    const reload = page.waitForResponse((r) => new RegExp(`/api/jobs/${jobs.stale.id}$`).test(r.url()) && r.request().method() === 'GET');
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'This request can no longer be cancelled.' }).filter({ visible: true })).toBeVisible();
    await reload;
    await expect(text(page, 'Finished')).toBeVisible();
    await expect(cancelButton(page)).toHaveCount(0);
    expect(jobRow(jobs.stale.id).status).toBe('Done');
  });

  test('stale: the hired worker cancelled first; the client\'s cancel is answered 409 or 200 and the page ends up Cancelled', async ({ page, browser }) => {
    await home(page, ANA);
    await openRequest(page, jobs.stale2.id);
    const w = await userContext(browser, JELENA);
    const c = await api(w.page, 'POST', `/api/jobs/${jobs.stale2.id}/cancel`);
    expect([c.status, c.body.status]).toEqual([200, 'cancelled']);
    await w.ctx.close();
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, 'Cancelled').or(page.getByRole('alert').filter({ hasText: 'This request can no longer be cancelled.' })).first()).toBeVisible();
    // after the reload the page says Jelena cancelled it
    await page.reload();
    await expect(text(page, 'Jelena cancelled this job.')).toBeVisible();
    expect(jobRow(jobs.stale2.id).status).toBe('Cancelled');
  });

  test('a 5xx or a network failure shows "Something went wrong. Try again." and the button stays; retry works', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.err.id);
    await page.route('**/api/jobs/*/cancel', (route) => failWith(route, 500));
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, ERR)).toBeVisible();
    await expect(dlg(page)).toHaveCount(0);
    await expect(cancelButton(page)).toBeEnabled();
    await page.unroute('**/api/jobs/*/cancel');
    await page.route('**/api/jobs/*/cancel', (route) => route.abort('failed'));
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, ERR)).toBeVisible();
    await expect(dlg(page)).toHaveCount(0);
    expect(jobRow(jobs.err.id).status).toBe('Assigned');
    await page.unroute('**/api/jobs/*/cancel');
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    await expect(text(page, ERR)).toHaveCount(0);
  });

  test('while sending the button is loading; the call link to Jelena is not offered after (gated response)', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.slow.id);
    await expect(callButton(page, 'Jelena')).toBeVisible();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route('**/api/jobs/*/cancel', async (route) => {
      await gate;
      await route.fallback();
    });
    await cancelButton(page).click();
    await confirm(page).click();
    await expect(dlg(page)).toHaveCount(0);
    await expect(jobRow(jobs.slow.id).status).toBe('Assigned');
    release();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    await expect(callButton(page, 'Jelena')).toHaveCount(0);
  });

  test('phone width and dark mode: the assigned dialog stays usable (screenshots in e2e/artifacts)', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:8081', viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await home(page, ANA);
    await openRequest(page, jobs.dark.id);
    await page.screenshot({ path: 'e2e/artifacts/us-0084-request-dark-phone.png', fullPage: true });
    await cancelButton(page).click();
    await expect(dlg(page)).toBeVisible();
    await expect(text(page, BODY)).toBeVisible();
    await page.screenshot({ path: 'e2e/artifacts/us-0084-dialog-dark-phone.png' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await keep(page).click();
    await ctx.close();
  });
});
