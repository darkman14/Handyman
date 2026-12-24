import { test, type Page } from '@playwright/test';
import { api } from './e04-helpers';
import { ERROR, MARKO, ANA, TITLE, cleanup5, expect, failWith, home, insertManyJobs, json, setStatus, sql } from './e05-helpers';

test.setTimeout(180_000);

const T = `${TITLE} 0070`;
type Item = { id: string; title: string; number: string | number };
const mineRows = (page: Page) => page.getByRole('button', { name: new RegExp(`^Open job #\\d+ ${T} \\d+`) }).filter({ visible: true }).filter({ hasText: ' · ' });
const loadMore = (page: Page) => page.getByRole('button', { name: 'Load more', exact: true }).filter({ visible: true });
const titles = (items: Item[]) => items.map((i) => i.title).filter((t) => t.startsWith(T));

test.describe('US-0070 open jobs load 20 at a time', () => {
  test.beforeAll(() => {
    cleanup5();
    insertManyJobs(25, `${T}`); // client Ana, Electrical, Bezanijska kosa; "<T> 01" is the newest
  });
  test.afterAll(() => cleanup5());

  test('AC1 the API gives 20 then 5, newest first, no duplicates or gaps', async ({ page }) => {
    await home(page, MARKO);
    const p1 = await api(page, 'GET', '/api/jobs/open');
    expect(p1.status).toBe(200);
    expect(p1.body.items).toHaveLength(20);
    expect(p1.body.nextCursor).toBeTruthy();
    const p2 = await api(page, 'GET', `/api/jobs/open?cursor=${encodeURIComponent(p1.body.nextCursor)}`);
    expect(p2.status).toBe(200);
    expect(p2.body.items).toHaveLength(5);
    expect(p2.body.nextCursor).toBeNull();
    const all = titles([...p1.body.items, ...p2.body.items]);
    expect(all).toEqual(Array.from({ length: 25 }, (_, i) => `${T} ${String(i + 1).padStart(2, '0')}`));
  });

  test('AC2 Load more appends the next page, disappears on the last page, and a job posted meanwhile is not duplicated and shows after refresh', async ({ page }) => {
    await home(page, MARKO);
    await expect(mineRows(page)).toHaveCount(20);
    await expect(loadMore(page)).toBeVisible();
    // a new job is posted between the pages
    sql(
      `insert into app.jobs (id, client_id, trade_id, title, description, area_id, street, house_number, status, created_at) select gen_random_uuid(), (select id from app.users where phone = '${ANA}'), ` +
        `(select id from app.trades where name = 'Electrical'), '${T} 00 posted meanwhile', 'Posted between page loads.', 113, 'Jurija Gagarina', '1', 'Open', now() returning id`,
    );
    await loadMore(page).click();
    await expect(mineRows(page)).toHaveCount(25);
    await expect(loadMore(page)).toHaveCount(0);
    const names = await mineRows(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    expect(new Set(names).size).toBe(names.length);
    await expect(page.getByText(`${T} 00 posted meanwhile`)).toHaveCount(0);
    await page.getByRole('button', { name: 'Refresh', exact: true }).filter({ visible: true }).click();
    await expect(page.getByText(`${T} 00 posted meanwhile`).filter({ visible: true })).toBeVisible();
    await expect(loadMore(page)).toBeVisible(); // 26 jobs again need a second page
    sql(`delete from app.jobs where title = '${T} 00 posted meanwhile' returning id`);
  });

  test('AC3 cursors the API did not issue are 400 validation_failed naming cursor, also another list cursor', async ({ browser, page }) => {
    // Ana's My requests cursor (she owns the 25 jobs)
    const ctx = await browser.newContext();
    const ana = await ctx.newPage();
    await home(ana, ANA);
    const mine = await api(ana, 'GET', '/api/jobs/mine');
    expect(mine.body.nextCursor).toBeTruthy();
    const foreign = mine.body.nextCursor as string;
    await ctx.close();

    await home(page, MARKO);
    for (const cursor of ['abc', 'aGVsbG8', foreign, foreign.slice(0, foreign.length - 6)]) {
      const r = await api(page, 'GET', `/api/jobs/open?cursor=${encodeURIComponent(cursor)}`);
      expect(r.status, cursor).toBe(400);
      expect(r.body.code).toBe('validation_failed');
      expect(JSON.stringify(r.body)).toContain('cursor');
    }
    const ok = await api(page, 'GET', '/api/jobs/open?foo=bar');
    expect(ok.status).toBe(200);
  });

  test('AC4 a job on page 1 that is cancelled or bid on does not break page 2', async ({ page }) => {
    await home(page, MARKO);
    const p1 = await api(page, 'GET', '/api/jobs/open');
    const first = (p1.body.items as Item[]).find((i) => i.title === `${T} 03`)!;
    setStatus(first.id, 'Cancelled');
    const bidOn = (p1.body.items as Item[]).find((i) => i.title === `${T} 04`)!;
    const w = new Date(Date.now() + 86_400_000);
    const sent = await api(page, 'POST', `/api/jobs/${bidOn.id}/bids`, {
      arrivalWindowStart: w.toISOString(), arrivalWindowEnd: new Date(w.getTime() + 2 * 3_600_000).toISOString(), diagnosticFee: 100, hourlyRate: 200, note: null,
    });
    expect(sent.status).toBe(201);
    const p2 = await api(page, 'GET', `/api/jobs/open?cursor=${encodeURIComponent(p1.body.nextCursor)}`);
    expect(p2.status).toBe(200);
    const seen = new Set((p1.body.items as Item[]).map((i) => i.id));
    for (const i of p2.body.items as Item[]) expect(seen.has(i.id)).toBe(false);
    expect(titles(p2.body.items)).toEqual(Array.from({ length: 5 }, (_, i) => `${T} ${String(i + 21).padStart(2, '0')}`));
    setStatus(first.id, 'Open');
    sql(`delete from app.bids where job_id = '${bidOn.id}' returning id`);
  });

  test('AC5 loading state, error with Try again, Load more failure keeps rows, Refresh reloads the first page', async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let mode: 'slow' | 'fail' | 'real' = 'slow';
    await page.route('**/api/jobs/open**', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      if (mode === 'slow') {
        await gate;
        return failWith(route, 500);
      }
      if (mode === 'fail') return failWith(route, 500);
      return route.fallback();
    });
    await home(page, MARKO);
    await expect(page.getByText('Loading open jobs').first()).toBeVisible();
    mode = 'fail';
    release();
    await expect(page.getByText(ERROR).filter({ visible: true }).first()).toBeVisible();
    const retry = page.getByRole('button', { name: 'Try again', exact: true }).filter({ visible: true });
    await expect(retry.first()).toBeVisible();
    mode = 'real';
    await retry.first().click();
    await expect(mineRows(page)).toHaveCount(20);
    // Load more fails: rows stay, "Try again" at the end
    mode = 'fail';
    await loadMore(page).click();
    await expect(page.getByText(ERROR).filter({ visible: true }).first()).toBeVisible();
    await expect(mineRows(page)).toHaveCount(20);
    mode = 'real';
    await page.getByRole('button', { name: 'Try again', exact: true }).filter({ visible: true }).last().click();
    await expect(mineRows(page)).toHaveCount(25);
    // Refresh goes back to the first page
    await page.getByRole('button', { name: 'Refresh', exact: true }).filter({ visible: true }).click();
    await expect(mineRows(page)).toHaveCount(20);
    expect(json).toBeTruthy();
  });
});
