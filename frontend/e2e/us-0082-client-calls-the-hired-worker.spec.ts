import { test } from '@playwright/test';
import {
  ANA, JELENA, MARKO, NIKOLA, T6, api, bid6, callButton, cleanup6, confirmHire, expect, hire6, hireButton, home, job6, nextJobJson, openRequest, sql, text, type J6,
} from './e06-helpers';

test.setTimeout(240_000);

const P = '0082';
const jobs: Record<string, J6> = {};
const bids: Record<string, Record<string, string>> = {};
const keysDeep = (o: unknown, acc: string[] = []): string[] => {
  if (Array.isArray(o)) o.forEach((v) => keysDeep(v, acc));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) (acc.push(k), keysDeep(v, acc));
  return acc;
};
const phoneKeys = (o: unknown) => keysDeep(o).filter((k) => /phone/i.test(k));

test.describe('US-0082 client sees the hired worker\'s phone and can call them', () => {
  test.beforeAll(() => {
    cleanup6(P);
    const mk = (k: string, status: 'Open' | 'Assigned' | 'Done' | 'Closed' | 'Cancelled') => {
      jobs[k] = job6(`${P} ${k}`, { status: status === 'Closed' || status === 'Cancelled' ? 'Done' : status });
      bids[k] = { jelena: bid6(jobs[k].id, JELENA, { minutesAgo: 5 }), nikola: bid6(jobs[k].id, NIKOLA, { minutesAgo: 6 }) };
      if (status === 'Open') return;
      hire6(jobs[k].id, bids[k].jelena, status === 'Assigned' ? 'Assigned' : 'Done');
      if (status === 'Closed' || status === 'Cancelled') sql(`update app.jobs set status = '${status}' where id = '${jobs[k].id}' returning id`);
    };
    mk('live', 'Open'); // hired through the app
    mk('hired', 'Assigned');
    mk('open', 'Open');
    mk('done', 'Done');
    mk('closed', 'Closed');
    mk('cancelled', 'Cancelled');
    bids.hired.marko = bid6(jobs.hired.id, MARKO, { status: 'Rejected' });
  });
  test.afterAll(() => cleanup6(P));

  test('AC1 right after the hire and after a reload: the Hired card shows "+381 60 000 0102" and "Call Jelena"; Nikola\'s card has no phone', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.live.id);
    await expect(text(page, '+381 60 000 0102')).toHaveCount(0);
    await expect(callButton(page, 'Jelena')).toHaveCount(0);
    await hireButton(page, 'Jelena').click();
    await confirmHire(page).click();
    await expect(text(page, 'You hired Jelena.')).toBeVisible();
    await expect(text(page, '+381 60 000 0102')).toBeVisible();
    const call = callButton(page, 'Jelena');
    await expect(call).toBeVisible();
    await expect(call).toHaveAccessibleName('Call Jelena, +381 60 000 0102');
    await expect(call).toContainText('Call Jelena');
    await expect(call).toHaveAttribute('href', 'tel:+381600000102');
    expect((await call.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const got = nextJobJson(page, jobs.hired.id);
    await openRequest(page, jobs.hired.id);
    const r = await got;
    await expect(text(page, '+381 60 000 0102')).toBeVisible();
    await expect(callButton(page, 'Jelena')).toHaveCount(1);
    await expect(callButton(page, 'Nikola')).toHaveCount(0);
    await expect(text(page, /\+381 60 000 0103/, false)).toHaveCount(0);
    const withPhone = r.json.bids.filter((b: any) => 'workerPhone' in b);
    expect(withPhone.map((b: any) => [b.workerName, b.status, b.workerPhone])).toEqual([['Jelena Petrović', 'accepted', '+381600000102']]);
    await page.reload();
    await expect(callButton(page, 'Jelena')).toBeVisible();
  });

  test('AC2 "Call Jelena" on web: the page stays, the number is still visible and selectable, no error', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.hired.id);
    const before = page.url();
    await callButton(page, 'Jelena').click();
    await page.waitForTimeout(500);
    expect(page.url()).toBe(before);
    await expect(text(page, '+381 60 000 0102')).toBeVisible();
    await expect(text(page, /Couldn't open the dialer/, false)).toHaveCount(0);
    expect(await text(page, '+381 60 000 0102').evaluate((el) => getComputedStyle(el).userSelect)).not.toBe('none');
  });

  test('AC3 no phone key on active or rejected bids, and none anywhere in GET /api/jobs/mine', async ({ page }) => {
    await home(page, ANA);
    const open = await api(page, 'GET', `/api/jobs/${jobs.open.id}`);
    expect(open.status).toBe(200);
    expect(phoneKeys(open.body)).toEqual([]);
    expect(open.body.bids).toHaveLength(2);
    const hired = await api(page, 'GET', `/api/jobs/${jobs.hired.id}`);
    const rejected = hired.body.bids.filter((b: any) => b.status === 'rejected');
    expect(rejected).toHaveLength(2);
    expect(rejected.every((b: any) => phoneKeys(b).length === 0)).toBe(true);
    expect(hired.text).not.toMatch(/\+381600000103|\+381600000101/);
    const mine = await api(page, 'GET', '/api/jobs/mine');
    expect(mine.status).toBe(200);
    expect(phoneKeys(mine.body)).toEqual([]);
    expect(mine.text).not.toMatch(/\+3816000001/);
  });

  test('AC4 Done keeps the phone and "Call Jelena"; Closed and Cancelled show no phone, no call button and no phone key', async ({ page }) => {
    await home(page, ANA);
    let got = nextJobJson(page, jobs.done.id);
    await openRequest(page, jobs.done.id);
    let r = await got;
    await expect(text(page, 'Finished')).toBeVisible();
    await expect(text(page, '+381 60 000 0102')).toBeVisible();
    await expect(callButton(page, 'Jelena')).toBeVisible();
    expect(phoneKeys(r.json)).toEqual(['workerPhone']);
    for (const [k, badge] of [['closed', 'Closed'], ['cancelled', 'Cancelled']] as const) {
      got = nextJobJson(page, jobs[k].id);
      await openRequest(page, jobs[k].id);
      r = await got;
      await expect(text(page, badge), k).toBeVisible();
      await expect(text(page, 'Hired'), k).toBeVisible(); // the card still says Hired
      await expect(text(page, '+381 60 000 0102'), k).toHaveCount(0);
      await expect(callButton(page, 'Jelena'), k).toHaveCount(0);
      expect(phoneKeys(r.json), k).toEqual([]);
    }
  });

  test('phone width and dark mode: the hired card fits (screenshot in e2e/artifacts)', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:8081', viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await home(page, ANA);
    await openRequest(page, jobs.hired.id);
    await expect(callButton(page, 'Jelena')).toBeVisible();
    await callButton(page, 'Jelena').scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'e2e/artifacts/us-0082-hired-dark-phone.png', fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await ctx.close();
  });
});
