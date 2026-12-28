import { test, type Page } from '@playwright/test';
import {
  ANA, CUBURA, JELENA, NIKOLA, STEFAN, SECRET_KEYS, api, bid6, callButton, expect, failWith, hire6, home, insertJob5, jobRow, nextJobJson, openRequest, sql, text, userContext, type J6,
} from './e06-helpers';

test.setTimeout(240_000);

const P = 'QA e96';
const jobs: Record<string, J6> = {};
const bids: Record<string, Record<string, string>> = {};
const title = (k: string) => `${P} ${k}`;
const ERR = 'Something went wrong. Try again.';

function cleanup96() {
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
function mkAssigned(k: string, hired = JELENA, other = NIKOLA) {
  jobs[k] = insertJob5({ title: title(k), trade: 'Appliance repair', areaId: CUBURA, street: 'Njegoševa', status: 'Open' });
  bids[k] = { hired: bid6(jobs[k].id, hired, { minutesAgo: 5 }), other: bid6(jobs[k].id, other, { minutesAgo: 6 }) };
  hire6(jobs[k].id, bids[k].hired);
}
const cancelJob = (page: Page) => page.getByRole('button', { name: 'Cancel job', exact: true }).filter({ visible: true });
const dlg = (page: Page) => page.getByRole('alertdialog', { name: 'Cancel this job?' });
const confirm = (page: Page) => dlg(page).getByRole('button', { name: 'Cancel job', exact: true });
const keep = (page: Page) => dlg(page).getByRole('button', { name: 'Keep job', exact: true });
const BODY = "Ana will see that you cancelled and will have to find someone else. If you were on your way, call them first. You can't undo this.";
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
const openWorker = async (page: Page, k: string) => {
  await page.goto(`/jobs/${jobs[k].id}`);
  await expect(heading(page, k)).toBeVisible();
};

test.describe('US-0096 hired worker cancels a job they cannot do', () => {
  test.beforeAll(() => {
    cleanup96();
    for (const k of ['dlg', 'ac2', 'ac3', 'ac4', 'stale', 'err', 'slow', 'dark', 'pending', 'live']) mkAssigned(k);
    // statuses and roles without the button
    jobs.open = insertJob5({ title: title('open'), trade: 'Appliance repair', areaId: CUBURA, street: 'Njegoševa', status: 'Open' });
    bids.open = { jelena: bid6(jobs.open.id, JELENA) };
    mkAssigned('done');
    sql(`update app.jobs set status = 'Done', finished_at = now() where id = '${jobs.done.id}' returning id`);
    mkAssigned('closed');
    sql(`update app.jobs set status = 'Closed', finished_at = now() where id = '${jobs.closed.id}' returning id`);
    mkAssigned('cancelled');
    sql(`update app.jobs set status = 'Cancelled' where id = '${jobs.cancelled.id}' returning id`);
  });
  test.afterAll(() => cleanup96());

  test('AC1 "Cancel job" shows only to the hired worker on an Assigned job: not on Open, Done, Closed, Cancelled, nor for a rejected bidder', async ({ page, browser }) => {
    await home(page, JELENA);
    await openWorker(page, 'dlg');
    await expect(cancelJob(page)).toBeVisible();
    expect((await cancelJob(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    for (const k of ['open', 'done', 'closed', 'cancelled']) {
      await openWorker(page, k);
      await expect(cancelJob(page), k).toHaveCount(0);
    }
    const n = await userContext(browser, NIKOLA);
    try {
      await openWorker(n.page, 'dlg');
      await expect(cancelJob(n.page)).toHaveCount(0);
      await expect(text(n.page, 'Not selected')).toBeVisible();
    } finally {
      await n.ctx.close();
    }
  });

  test('AC1 the dialog says "Cancel this job?" with Ana\'s text; Keep job, Escape and Enter-then-Escape send nothing; Cancel job sends one POST on a double tap', async ({ page }) => {
    const calls = await watchCancel(page);
    await home(page, JELENA);
    await openWorker(page, 'dlg');
    const trigger = cancelJob(page);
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
    await expect(text(page, 'You cancelled this job.')).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(jobRow(jobs.dlg.id).status).toBe('Cancelled');
  });

  test('AC2 200 with the worker shape: "Cancelled", "You cancelled this job.", street only, no "Call Ana", My bids reads "Job cancelled"; a refresh keeps it', async ({ page }) => {
    await home(page, JELENA);
    await openWorker(page, 'ac2');
    await expect(text(page, 'Njegoševa 15')).toBeVisible();
    const answered = page.waitForResponse((r) => r.url().endsWith(`/api/jobs/${jobs.ac2.id}/cancel`) && r.request().method() === 'POST');
    await cancelJob(page).click();
    await confirm(page).click();
    const res = await answered;
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('cancelled');
    expect(keysDeep(body).filter((k) => SECRET_KEYS.includes(k))).toEqual([]);
    const check = async () => {
      await expect(text(page, 'Cancelled')).toBeVisible();
      await expect(text(page, 'You cancelled this job.')).toBeVisible();
      await expect(text(page, 'Njegoševa')).toBeVisible();
      await expect(text(page, /Njegoševa 15|Entrance|Client:|Ring twice|\+381 60 000 0201/, false)).toHaveCount(0);
      await expect(callButton(page, 'Ana')).toHaveCount(0);
      await expect(cancelJob(page)).toHaveCount(0);
      await expect(text(page, 'Job cancelled')).toBeVisible();
    };
    await check();
    await page.reload();
    await expect(heading(page, 'ac2')).toBeVisible();
    await check();
    await page.goto('/home');
    await expect(myBidsOpen(page, 'ac2')).toBeVisible();
    await expect(page.getByText('Job cancelled', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: `Withdraw bid, #${jobs.ac2.number} ${title('ac2')}`, exact: true }).filter({ visible: true })).toHaveCount(0);
  });

  test('AC3 Ana sees "Cancelled" and "Jelena cancelled this job." without Jelena\'s phone, My requests shows Cancelled, no rating owed by either side', async ({ page, browser }) => {
    const j = await userContext(browser, JELENA);
    const calls = await api(j.page, 'POST', `/api/jobs/${jobs.ac3.id}/cancel`);
    expect([calls.status, calls.body.status]).toEqual([200, 'cancelled']);
    await j.ctx.close();
    await home(page, ANA);
    const got = nextJobJson(page, jobs.ac3.id);
    await openRequest(page, jobs.ac3.id);
    const r = await got;
    expect(r.json.status).toBe('cancelled');
    expect(r.json.cancelledBy).toBe('worker');
    expect(keysDeep(r.json.bids).filter((k) => /phone/i.test(k))).toEqual([]);
    expect(r.text).not.toMatch(/\+3816000001/);
    await expect(text(page, 'Cancelled')).toHaveCount(1);
    await expect(text(page, 'Jelena cancelled this job.')).toBeVisible();
    await expect(callButton(page, 'Jelena')).toHaveCount(0);
    await expect(text(page, /\+381 60 000 0102/, false)).toHaveCount(0);
    await expect(cancelButtonClient(page)).toHaveCount(0);
    await page.goto('/home');
    await expect(
      page.getByRole('button', { name: new RegExp(`^#${jobs.ac3.number} ${title('ac3')}\\. Cancelled\\.`) }).filter({ visible: true }),
    ).toBeVisible();
    // no rating owed because of it: no rating rows, the rating gate does not show, Ana can still post
    expect(sql(`select count(*) c from app.ratings where job_id = '${jobs.ac3.id}'`)[0].c).toBe(0);
    await expect(page.getByText(/rate/i).filter({ visible: true }).filter({ hasText: /Rate .* to continue|You need to rate/ })).toHaveCount(0);
  });

  test('AC4 Ana cancelled: Ana sees "You cancelled this request.", Jelena "The client cancelled this job.", Nikola only "Cancelled" and a JSON without who cancelled', async ({ page, browser }) => {
    await home(page, ANA);
    await openRequest(page, jobs.ac4.id);
    await cancelButtonClient(page).click();
    await page.getByRole('alertdialog', { name: 'Cancel this request?' }).getByRole('button', { name: 'Cancel request', exact: true }).click();
    await expect(text(page, 'Request cancelled')).toBeVisible();
    await expect(text(page, 'You cancelled this request.')).toBeVisible();
    const j = await userContext(browser, JELENA);
    const n = await userContext(browser, NIKOLA);
    try {
      let got = nextJobJson(j.page, jobs.ac4.id);
      await myBidsOpen(j.page, 'ac4').click();
      let r = await got;
      expect(r.json.cancelledBy).toBe('client');
      await expect(text(j.page, 'The client cancelled this job.')).toBeVisible();
      await expect(text(j.page, 'Cancelled')).toBeVisible();
      got = nextJobJson(n.page, jobs.ac4.id);
      await myBidsOpen(n.page, 'ac4').click();
      r = await got;
      expect(r.text).not.toMatch(/cancelledBy|cancelled_by/);
      expect(keysDeep(r.json).filter((k) => SECRET_KEYS.includes(k))).toEqual([]);
      await expect(text(n.page, 'Cancelled')).toBeVisible();
      await expect(text(n.page, /cancelled this job|You cancelled/, false)).toHaveCount(0);
    } finally {
      await j.ctx.close();
      await n.ctx.close();
    }
  });

  test('AC5 409 job_not_cancellable shows "This job can no longer be cancelled." and reloads the page', async ({ page }) => {
    await home(page, JELENA);
    await openWorker(page, 'stale');
    sql(`update app.jobs set status = 'Done', finished_at = now() where id = '${jobs.stale.id}' returning id`);
    const reload = page.waitForResponse((r) => new RegExp(`/api/jobs/${jobs.stale.id}$`).test(r.url()) && r.request().method() === 'GET');
    await cancelJob(page).click();
    await confirm(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'This job can no longer be cancelled.' }).filter({ visible: true })).toBeVisible();
    await reload;
    await expect(text(page, 'Finished')).toBeVisible();
    await expect(cancelJob(page)).toHaveCount(0);
    expect(jobRow(jobs.stale.id).status).toBe('Done');
  });

  test('AC5 a 5xx or a network failure shows "Something went wrong. Try again." and the button stays; retry works', async ({ page }) => {
    await home(page, JELENA);
    await openWorker(page, 'err');
    await page.route('**/api/jobs/*/cancel', (route) => failWith(route, 500));
    await cancelJob(page).click();
    await confirm(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERR }).filter({ visible: true })).toBeVisible();
    await expect(dlg(page)).toHaveCount(0);
    await expect(cancelJob(page)).toBeEnabled();
    await page.unroute('**/api/jobs/*/cancel');
    await page.route('**/api/jobs/*/cancel', (route) => route.abort('failed'));
    await cancelJob(page).click();
    await confirm(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERR }).filter({ visible: true })).toBeVisible();
    await expect(dlg(page)).toHaveCount(0);
    await expect(cancelJob(page)).toBeVisible();
    expect(jobRow(jobs.err.id).status).toBe('Assigned');
    await page.unroute('**/api/jobs/*/cancel');
    await cancelJob(page).click();
    await confirm(page).click();
    await expect(text(page, 'You cancelled this job.')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: ERR })).toHaveCount(0);
  });

  test('while sending, the page stays and a second tap is ignored (gated response)', async ({ page }) => {
    const calls = await watchCancel(page);
    await home(page, JELENA);
    await openWorker(page, 'slow');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route('**/api/jobs/*/cancel', async (route) => {
      await gate;
      await route.fallback();
    });
    await cancelJob(page).click();
    await confirm(page).click();
    await expect(dlg(page)).toHaveCount(0);
    expect(jobRow(jobs.slow.id).status).toBe('Assigned');
    release();
    await expect(text(page, 'You cancelled this job.')).toBeVisible();
    expect(calls).toHaveLength(1);
  });

  test('a hired worker whose profile is pending approval again can still cancel; the client page open at the time shows the change after a refresh', async ({ page, browser }) => {
    mkAssigned('pend2', STEFAN, NIKOLA);
    const was = sql(`select approved_at from app.worker_profiles where user_id = (select id from app.users where phone = '${STEFAN}')`)[0].approved_at as string | null;
    const ana = await userContext(browser, ANA);
    try {
      await openRequest(ana.page, jobs.pend2.id);
      await expect(text(ana.page, 'Worker hired')).toBeVisible();
      await home(page, STEFAN);
      await openWorker(page, 'pend2');
      sql(`update app.worker_profiles set approved_at = null where user_id = (select id from app.users where phone = '${STEFAN}')`);
      await cancelJob(page).click();
      await confirm(page).click();
      await expect(text(page, 'You cancelled this job.')).toBeVisible();
      expect(jobRow(jobs.pend2.id).status).toBe('Cancelled');
      // the client page still shows the old state until refresh
      await expect(text(ana.page, 'Worker hired')).toBeVisible();
      await ana.page.reload();
      await expect(text(ana.page, /^Stefan.* cancelled this job\.$/, false).or(text(ana.page, /cancelled this job\./, false)).first()).toBeVisible();
      await expect(text(ana.page, 'Cancelled')).toHaveCount(1);
    } finally {
      sql(`update app.worker_profiles set approved_at = ${was ? `'${was}'` : 'null'} where user_id = (select id from app.users where phone = '${STEFAN}')`);
      await ana.ctx.close();
    }
  });

  test('Jelena cannot bid on the cancelled job again (409), and it is not in her Open jobs', async ({ page }) => {
    await home(page, JELENA);
    const start = Date.now() + 2 * 86_400_000;
    const r = await api(page, 'POST', `/api/jobs/${jobs.ac3.id}/bids`, {
      arrivalWindowStart: new Date(start).toISOString(), arrivalWindowEnd: new Date(start + 7_200_000).toISOString(), diagnosticFee: 100, hourlyRate: 200, note: null,
    });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
    await expect(page.getByRole('button', { name: new RegExp(`^Open job #${jobs.ac3.number} ${title('ac3')}`) }).filter({ visible: true }).filter({ hasText: ' · ' })).toHaveCount(0);
  });

  test('flow: the worker page opened while hired shows the address; after the client cancels, a refresh drops it', async ({ page, browser }) => {
    await home(page, JELENA);
    await openWorker(page, 'live');
    await expect(text(page, 'Njegoševa 15')).toBeVisible();
    const a = await userContext(browser, ANA);
    const c = await api(a.page, 'POST', `/api/jobs/${jobs.live.id}/cancel`);
    expect(c.status).toBe(200);
    await a.ctx.close();
    await page.reload();
    await expect(text(page, 'The client cancelled this job.')).toBeVisible();
    await expect(text(page, /Njegoševa 15|Client:/, false)).toHaveCount(0);
  });

  test('phone width and dark mode: the worker dialog stays usable (screenshots in e2e/artifacts)', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:8081', viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await home(page, JELENA);
    await openWorker(page, 'dark');
    await page.screenshot({ path: 'e2e/artifacts/us-0096-job-dark-phone.png', fullPage: true });
    await cancelJob(page).click();
    await expect(dlg(page)).toBeVisible();
    await expect(text(page, BODY)).toBeVisible();
    await page.screenshot({ path: 'e2e/artifacts/us-0096-dialog-dark-phone.png' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await keep(page).click();
    await ctx.close();
  });
});

const cancelButtonClient = (page: Page) => page.getByRole('button', { name: 'Cancel request', exact: true }).filter({ visible: true });
