import { test, type Page } from '@playwright/test';
import {
  ANA, CUBURA, NIKOLA, STEFAN, SECRET_KEYS, api, bid6, callButton, expect, failWith, hire6, home, insertJob5, jobRow, openRequest, sql, text, userContext, type J6,
} from './e06-helpers';

test.setTimeout(240_000);

const P = 'QA e85';
const jobs: Record<string, J6> = {};
const title = (k: string) => `${P} ${k}`;
const ERR = 'Something went wrong. Try again.';
const UPDATED = 'This job was already updated.';

function cleanup85(onlyDone = false) {
  sql(
    `with j as (select id from app.jobs where title like '${P}%'${onlyDone ? " and status in ('Done','Closed')" : ''}), ` +
      `r as (delete from app.ratings where job_id in (select id from j)), ` +
      `p as (delete from app.job_photos where job_id in (select id from j)), ` +
      `u as (update app.jobs set accepted_bid_id = null where id in (select id from j)), ` +
      `b as (delete from app.bids where job_id in (select id from j)) ` +
      `delete from app.jobs where id in (select id from j)`,
  );
}
/** Assigned job: Stefan hired, Nikola rejected. */
function mkAssigned(k: string, status: 'Assigned' | 'Done' = 'Assigned') {
  jobs[k] = insertJob5({ title: title(k), trade: 'Appliance repair', areaId: CUBURA, street: 'Njegoševa', status: 'Open' });
  const hired = bid6(jobs[k].id, STEFAN, { minutesAgo: 5 });
  bid6(jobs[k].id, NIKOLA, { minutesAgo: 6 });
  hire6(jobs[k].id, hired, status);
}
const finishBtn = (page: Page) => page.getByRole('button', { name: 'Mark work as finished', exact: true }).filter({ visible: true });
const cancelReq = (page: Page) => page.getByRole('button', { name: 'Cancel request', exact: true }).filter({ visible: true });
const cancelJob = (page: Page) => page.getByRole('button', { name: 'Cancel job', exact: true }).filter({ visible: true });
const dlg = (page: Page) => page.getByRole('alertdialog', { name: 'Mark work as finished?' });
const confirm = (page: Page) => dlg(page).getByRole('button', { name: 'Mark as finished', exact: true });
const notNow = (page: Page) => dlg(page).getByRole('button', { name: 'Not now', exact: true });
const alertWith = (page: Page, t: string) => page.getByRole('alert').filter({ hasText: t }).filter({ visible: true });
const heading = (page: Page, k: string) => page.getByRole('heading', { name: `#${jobs[k].number} ${title(k)}` }).filter({ visible: true });
const openWorker = async (page: Page, k: string) => {
  await page.goto(`/jobs/${jobs[k].id}`);
  await expect(heading(page, k)).toBeVisible();
};
async function watchFinish(page: Page) {
  const calls: string[] = [];
  await page.route('**/api/jobs/*/finish', (route) => {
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

test.describe('US-0085 client or hired worker marks the work as finished', () => {
  test.beforeAll(() => {
    cleanup85();
    for (const k of ['ac1', 'dlgC', 'dlgW', 'ac3c', 'ac3w', 'ac4', 'staleC', 'staleW', 'errC', 'errW', 'slow', 'dark', 'pend']) mkAssigned(k);
    jobs.open = insertJob5({ title: title('open'), trade: 'Appliance repair', areaId: CUBURA, street: 'Njegoševa', status: 'Open' });
    mkAssigned('done', 'Done');
    mkAssigned('cancelled');
    sql(`update app.jobs set status = 'Cancelled' where id = '${jobs.cancelled.id}' returning id`);
  });
  test.afterEach(() => cleanup85(true));
  test.afterAll(() => cleanup85());

  test('AC1 "Mark work as finished" shows to Ana and the hired worker on an Assigned job only, not on Open, Done, Cancelled, nor for the rejected bidder', async ({ page, browser }) => {
    await home(page, ANA);
    await openRequest(page, jobs.ac1.id);
    await expect(finishBtn(page)).toBeVisible();
    expect((await finishBtn(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(cancelReq(page)).toBeVisible(); // cancel stays, a separate button
    for (const k of ['open', 'done', 'cancelled']) {
      await openRequest(page, jobs[k].id);
      await expect(finishBtn(page), `client ${k}`).toHaveCount(0);
    }
    const s = await userContext(browser, STEFAN);
    const n = await userContext(browser, NIKOLA);
    try {
      await openWorker(s.page, 'ac1');
      await expect(finishBtn(s.page)).toBeVisible();
      await expect(cancelJob(s.page)).toBeVisible();
      for (const k of ['done', 'cancelled']) {
        await openWorker(s.page, k);
        await expect(finishBtn(s.page), `worker ${k}`).toHaveCount(0);
      }
      await openWorker(n.page, 'ac1');
      await expect(text(n.page, 'Not selected')).toBeVisible();
      await expect(finishBtn(n.page)).toHaveCount(0);
    } finally {
      await s.ctx.close();
      await n.ctx.close();
    }
  });

  test('AC2 client: dialog "Mark work as finished?" with the worker name; Not now, Escape send nothing; Mark as finished sends one POST on a double tap', async ({ page }) => {
    const calls = await watchFinish(page);
    await home(page, ANA);
    await openRequest(page, jobs.dlgC.id);
    const trigger = finishBtn(page);
    await trigger.click();
    await expect(dlg(page)).toBeVisible();
    await expect(text(page, "You and Stefan will then rate each other. You can't undo this.")).toBeVisible();
    await notNow(page).click();
    await expect(dlg(page)).toHaveCount(0);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(dlg(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg(page)).toHaveCount(0);
    expect(calls).toHaveLength(0);
    expect(jobRow(jobs.dlgC.id).status).toBe('Assigned');
    await trigger.click();
    await confirm(page).dblclick();
    await expect(text(page, 'Finished')).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(jobRow(jobs.dlgC.id).status).toBe('Done');
  });

  test('AC2 worker: dialog names Ana; Not now and Escape send nothing; one POST on a double tap', async ({ page }) => {
    const calls = await watchFinish(page);
    await home(page, STEFAN);
    await openWorker(page, 'dlgW');
    const trigger = finishBtn(page);
    await trigger.click();
    await expect(dlg(page)).toBeVisible();
    await expect(text(page, "You and Ana will then rate each other. You can't undo this.")).toBeVisible();
    await notNow(page).click();
    await expect(dlg(page)).toHaveCount(0);
    await trigger.click();
    await page.keyboard.press('Escape');
    await expect(dlg(page)).toHaveCount(0);
    expect(calls).toHaveLength(0);
    await trigger.click();
    await confirm(page).dblclick();
    await expect(text(page, 'Finished')).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(jobRow(jobs.dlgW.id).status).toBe('Done');
  });

  test('AC3 client confirms: 200 in the client shape (done), "Finished", no finish or cancel button, kept after refresh; the worker sees it after a refresh', async ({ page, browser }) => {
    const s = await userContext(browser, STEFAN);
    try {
      await openWorker(s.page, 'ac3c');
      await expect(finishBtn(s.page)).toBeVisible();
      await home(page, ANA);
      await openRequest(page, jobs.ac3c.id);
      const answered = page.waitForResponse((r) => r.url().endsWith(`/api/jobs/${jobs.ac3c.id}/finish`) && r.request().method() === 'POST');
      await finishBtn(page).click();
      await confirm(page).click();
      const res = await answered;
      expect(res.status()).toBe(200);
      expect((await res.json()).status).toBe('done');
      const check = async () => {
        await expect(text(page, 'Finished')).toBeVisible();
        await expect(finishBtn(page)).toHaveCount(0);
        await expect(cancelReq(page)).toHaveCount(0);
      };
      await check();
      await page.reload();
      await expect(page.getByRole('heading', { name: /^Request #\d+$/ }).filter({ visible: true })).toBeVisible();
      await check();
      await s.page.reload();
      await expect(heading(s.page, 'ac3c')).toBeVisible();
      await expect(text(s.page, 'Finished')).toBeVisible();
      await expect(finishBtn(s.page)).toHaveCount(0);
      await expect(cancelJob(s.page)).toHaveCount(0);
    } finally {
      await s.ctx.close();
    }
  });

  test('AC3 worker confirms: 200 in the worker shape (done, no secrets beyond own view), "Finished", no finish or cancel button; Ana sees it after a refresh', async ({ page, browser }) => {
    const a = await userContext(browser, ANA);
    try {
      await openRequest(a.page, jobs.ac3w.id);
      await expect(finishBtn(a.page)).toBeVisible();
      await home(page, STEFAN);
      await openWorker(page, 'ac3w');
      const answered = page.waitForResponse((r) => r.url().endsWith(`/api/jobs/${jobs.ac3w.id}/finish`) && r.request().method() === 'POST');
      await finishBtn(page).click();
      await confirm(page).click();
      const res = await answered;
      expect(res.status()).toBe(200);
      const body = await res.json();
      expect(body.status).toBe('done');
      expect(keysDeep(body).filter((k) => ['bids', 'clientId', 'cancelledBy'].includes(k))).toEqual([]);
      await expect(text(page, 'Finished')).toBeVisible();
      await expect(finishBtn(page)).toHaveCount(0);
      await expect(cancelJob(page)).toHaveCount(0);
      await page.reload();
      await expect(heading(page, 'ac3w')).toBeVisible();
      await expect(text(page, 'Finished')).toBeVisible();
      await expect(finishBtn(page)).toHaveCount(0);
      await a.page.reload();
      await expect(text(a.page, 'Finished')).toBeVisible();
      await expect(finishBtn(a.page)).toHaveCount(0);
      await expect(cancelReq(a.page)).toHaveCount(0);
    } finally {
      await a.ctx.close();
    }
  });

  test('AC4 Done: the worker keeps the full address and "Call Ana", Ana keeps "Call Stefan"; the rejected bidder sees neither', async ({ page, browser }) => {
    const a = await userContext(browser, ANA);
    const n = await userContext(browser, NIKOLA);
    try {
      await home(page, STEFAN);
      await openWorker(page, 'ac4');
      const r = await api(a.page, 'POST', `/api/jobs/${jobs.ac4.id}/finish`);
      expect(r.status).toBe(200);
      await page.reload();
      await expect(heading(page, 'ac4')).toBeVisible();
      await expect(text(page, 'Finished')).toBeVisible();
      await expect(text(page, 'Njegoševa 15', true)).toBeVisible();
      await expect(text(page, /Entrance|Ring twice/, false).first()).toBeVisible();
      await expect(callButton(page, 'Ana')).toBeVisible();
      await expect(callButton(page, 'Ana')).toHaveAttribute('href', /^tel:\+?381600000201$/);
      await openRequest(a.page, jobs.ac4.id);
      await expect(text(a.page, 'Finished')).toBeVisible();
      await expect(callButton(a.page, 'Stefan')).toBeVisible();
      await openWorker(n.page, 'ac4');
      await expect(callButton(n.page, 'Ana')).toHaveCount(0);
      await expect(text(n.page, /Ring twice|Njegoševa 15/, false)).toHaveCount(0);
    } finally {
      await a.ctx.close();
      await n.ctx.close();
    }
  });

  test('AC5 client: 409 job_not_assigned shows "This job was already updated.", reloads and shows the current status', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.staleC.id);
    sql(`update app.jobs set status = 'Cancelled' where id = '${jobs.staleC.id}' returning id`);
    const reload = page.waitForResponse((r) => new RegExp(`/api/jobs/${jobs.staleC.id}$`).test(r.url()) && r.request().method() === 'GET');
    await finishBtn(page).click();
    await confirm(page).click();
    await expect(alertWith(page, UPDATED)).toBeVisible();
    await reload;
    await expect(text(page, 'Cancelled').first()).toBeVisible();
    await expect(finishBtn(page)).toHaveCount(0);
    expect(jobRow(jobs.staleC.id).status).toBe('Cancelled');
  });

  test('AC5 worker: other side finished first, so the 409 shows "This job was already updated." and the page shows Finished', async ({ page, browser }) => {
    const a = await userContext(browser, ANA);
    try {
      await home(page, STEFAN);
      await openWorker(page, 'staleW');
      const f = await api(a.page, 'POST', `/api/jobs/${jobs.staleW.id}/finish`);
      expect(f.status).toBe(200);
      const answered = page.waitForResponse((r) => r.url().endsWith(`/api/jobs/${jobs.staleW.id}/finish`) && r.request().method() === 'POST');
      await finishBtn(page).click();
      await confirm(page).click();
      expect((await answered).status()).toBe(409);
      await expect(alertWith(page, UPDATED)).toBeVisible();
      await expect(text(page, 'Finished')).toBeVisible();
      await expect(finishBtn(page)).toHaveCount(0);
    } finally {
      await a.ctx.close();
    }
  });

  test('AC5 a 5xx or a network failure shows "Something went wrong. Try again." and the button stays; retry works (client and worker)', async ({ page, browser }) => {
    await home(page, ANA);
    await openRequest(page, jobs.errC.id);
    await page.route('**/api/jobs/*/finish', (route) => failWith(route, 500));
    await finishBtn(page).click();
    await confirm(page).click();
    await expect(alertWith(page, ERR)).toBeVisible();
    await expect(dlg(page)).toHaveCount(0);
    await expect(finishBtn(page)).toBeEnabled();
    await page.unroute('**/api/jobs/*/finish');
    await page.route('**/api/jobs/*/finish', (route) => route.abort('failed'));
    await finishBtn(page).click();
    await confirm(page).click();
    await expect(alertWith(page, ERR)).toBeVisible();
    await expect(dlg(page)).toHaveCount(0);
    await expect(finishBtn(page)).toBeVisible();
    expect(jobRow(jobs.errC.id).status).toBe('Assigned');
    await page.unroute('**/api/jobs/*/finish');
    await finishBtn(page).click();
    await confirm(page).click();
    await expect(text(page, 'Finished')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: ERR })).toHaveCount(0);

    const s = await userContext(browser, STEFAN);
    try {
      await openWorker(s.page, 'errW');
      await s.page.route('**/api/jobs/*/finish', (route) => failWith(route, 503));
      await finishBtn(s.page).click();
      await confirm(s.page).click();
      await expect(alertWith(s.page, ERR)).toBeVisible();
      await expect(finishBtn(s.page)).toBeEnabled();
      expect(jobRow(jobs.errW.id).status).toBe('Assigned');
    } finally {
      await s.ctx.close();
    }
  });

  test('while sending, a second tap is ignored and one POST goes out (gated response)', async ({ page }) => {
    const calls = await watchFinish(page);
    await home(page, ANA);
    await openRequest(page, jobs.slow.id);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route('**/api/jobs/*/finish', async (route) => {
      await gate;
      await route.fallback();
    });
    await finishBtn(page).click();
    await confirm(page).click();
    await expect(dlg(page)).toHaveCount(0);
    expect(jobRow(jobs.slow.id).status).toBe('Assigned');
    release();
    await expect(text(page, 'Finished')).toBeVisible();
    expect(calls).toHaveLength(1);
  });

  test('a hired worker whose profile is pending approval again can still finish', async ({ page }) => {
    const was = sql(`select approved_at from app.worker_profiles where user_id = (select id from app.users where phone = '${STEFAN}')`)[0].approved_at as string | null;
    try {
      await home(page, STEFAN);
      await openWorker(page, 'pend');
      sql(`update app.worker_profiles set approved_at = null where user_id = (select id from app.users where phone = '${STEFAN}')`);
      await finishBtn(page).click();
      await confirm(page).click();
      await expect(text(page, 'Finished')).toBeVisible();
      expect(jobRow(jobs.pend.id).status).toBe('Done');
    } finally {
      sql(`update app.worker_profiles set approved_at = ${was ? `'${was}'` : 'null'} where user_id = (select id from app.users where phone = '${STEFAN}')`);
    }
  });

  test('phone width and dark mode: the dialog stays usable (screenshots in e2e/artifacts)', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:8081', viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await home(page, STEFAN);
    await openWorker(page, 'dark');
    await page.screenshot({ path: 'e2e/artifacts/us-0085-job-dark-phone.png', fullPage: true });
    await finishBtn(page).click();
    await expect(dlg(page)).toBeVisible();
    await page.screenshot({ path: 'e2e/artifacts/us-0085-dialog-dark-phone.png' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await notNow(page).click();
    await ctx.close();
  });
});

void SECRET_KEYS;
