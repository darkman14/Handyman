import { test, type Page, type Route } from '@playwright/test';
import { ADMIN, CORS, ERROR, N_WORKER2 as C3, NIKOLA, deleteProfile, expect, greeting, signIn } from './e03-helpers';
import { PETAR, api, deleteClientData, insertBid, insertJob, jobsOf, newClient } from './e04-helpers';

test.setTimeout(150_000);
test.use({ locale: 'en-GB' }); // dates are shown in the device locale: "8 Dec 2026"

const T = 'QA e04 0057';
const JELENA = '+381600000102';

type MockJob = Record<string, unknown>;
const mockJob = (n: number, o: MockJob = {}): MockJob => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  number: n,
  title: `Mock request ${n}`,
  description: 'Mocked description of the problem.',
  trade: { id: 1, name: 'Plumbing' },
  area: { id: 108, name: 'Čubura', parentId: 1, parentName: 'Vračar' },
  street: 'Njegoševa',
  houseNumber: '24',
  entrance: null,
  floor: null,
  apartment: null,
  addressNote: null,
  status: 'open',
  createdAt: new Date(Date.UTC(2026, 11, 8, 10, 0, 0) - n * 60_000).toISOString(),
  photoCount: 0,
  photos: [],
  bidCount: 0,
  bids: [],
  ...o,
});

/** Answers GET /api/jobs/mine from `answer(cursor, n)`; returns the cursors seen. */
async function mockList(page: Page, answer: (cursor: string | null, n: number, route: Route) => Promise<void> | void) {
  const seen: (string | null)[] = [];
  await page.route('**/api/jobs/mine**', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    seen.push(cursor);
    return answer(cursor, seen.length, route);
  });
  return seen;
}
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, headers: CORS, json: body });

const rows = (page: Page) => page.getByRole('button', { name: /^#\d+ .*\. (Open|Worker hired|Finished|Closed|Cancelled)\. /, includeHidden: false });

test.describe('US-0057 client sees My requests', () => {
  test.beforeAll(() => {
    deleteClientData(C3, 'QA e04%');
  });
  test.afterEach(() => deleteClientData(C3, 'QA e04%'));
  test.afterAll(() => deleteProfile(C3));

  test('AC1 the home shows Post request and My requests; a row has number, title, trade, neighborhood, status, bid count and date', async ({ page }) => {
    await newClient(page, C3);
    const open = insertJob(C3, { title: `${T} Dishwasher does not drain`, createdAt: '2026-12-08T10:00:00Z' });
    insertBid(open, NIKOLA, { hoursAgo: 3 });
    insertBid(open, JELENA, { hoursAgo: 4 });
    const done = insertJob(C3, { title: `${T} finished`, status: 'Done', createdAt: '2026-12-07T10:00:00Z' });
    insertBid(done, JELENA, { status: 'Accepted' });
    for (const [i, s] of (['Assigned', 'Closed', 'Cancelled'] as const).entries()) insertJob(C3, { title: `${T} ${s}`, status: s, createdAt: `2026-12-0${i + 1}T10:00:00Z` });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'My requests' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post request', exact: true }).filter({ visible: true })).toBeVisible();
    const n = (title: string) => jobsOf(C3).find((j) => j.title === title)!.number;
    const rowFor = (title: string) => page.getByRole('button', { name: new RegExp(`^#${n(title)} ${title}\\. `) });
    await expect(rowFor(`${T} Dishwasher does not drain`)).toHaveAccessibleName(`#${n(`${T} Dishwasher does not drain`)} ${T} Dishwasher does not drain. Open. 2 bids`);
    await expect(rowFor(`${T} Dishwasher does not drain`)).toContainText('Appliance repair · Čubura');
    await expect(rowFor(`${T} Dishwasher does not drain`)).toContainText('8 Dec 2026');
    await expect(rowFor(`${T} finished`)).toHaveAccessibleName(/Finished\. 1 bid$/);
    await expect(rowFor(`${T} Assigned`)).toHaveAccessibleName(/Worker hired\. No bids yet$/);
    await expect(rowFor(`${T} Closed`)).toHaveAccessibleName(/Closed\. No bids yet$/);
    await expect(rowFor(`${T} Cancelled`)).toHaveAccessibleName(/Cancelled\. No bids yet$/);
    // newest first
    const names = await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    const mine = names.filter((x) => x.includes(T));
    expect(mine.map((x) => x.split('. ')[1])).toEqual(['Open', 'Finished', 'Cancelled', 'Closed', 'Worker hired']);
  });

  test('AC1 workers and the admin see no Post request and no My requests', async ({ page }) => {
    await signIn(page, NIKOLA, /\/home$/);
    await expect(greeting(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post request' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'My requests' })).toHaveCount(0);
    expect((await api(page, 'GET', '/api/jobs/mine')).status).toBe(403);
  });

  test('AC1 the admin home has no Post request and no My requests', async ({ page }) => {
    await signIn(page, ADMIN, /\/home$/);
    await expect(greeting(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post request' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'My requests' })).toHaveCount(0);
  });

  test('AC2 the list shows only my own requests (another client\'s job never appears)', async ({ page }) => {
    await newClient(page, C3);
    insertJob(C3, { title: `${T} mine only` });
    await page.reload();
    await expect(rows(page).filter({ hasText: `${T} mine only` })).toBeVisible();
    const mine = await api(page, 'GET', '/api/jobs/mine');
    expect(mine.body.items.every((j: { title: string }) => j.title.startsWith(T))).toBe(true);
  });

  test('AC3 mocked: 25 requests - 20 first, Load more adds the last 5 in order without duplicates, then Load more is gone', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    const all = Array.from({ length: 25 }, (_, i) => mockJob(100 - i));
    const seen = await mockList(page, (cursor, _n, route) =>
      cursor === null ? json(route, { items: all.slice(0, 20), nextCursor: 'c-2' }) : json(route, { items: all.slice(20), nextCursor: null }),
    );
    await page.reload();
    await expect(rows(page)).toHaveCount(20);
    await expect(page.getByRole('button', { name: 'Load more', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Load more', exact: true }).click();
    await expect(rows(page)).toHaveCount(25);
    await expect(page.getByRole('button', { name: 'Load more', exact: true })).toHaveCount(0);
    const nums = (await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))).map((l) => Number(/^#(\d+)/.exec(l)![1]));
    expect(nums).toEqual(Array.from({ length: 25 }, (_, i) => 100 - i));
    expect(seen).toEqual([null, 'c-2']);
  });

  test('AC3 exactly 20 requests: one page, no Load more', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await mockList(page, (_c, _n, route) => json(route, { items: Array.from({ length: 20 }, (_, i) => mockJob(50 - i)), nextCursor: null }));
    await page.reload();
    await expect(rows(page)).toHaveCount(20);
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  });

  test('AC3 a Load more button works with the keyboard (Enter) and shows a loading state', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await mockList(page, async (cursor, _n, route) => {
      if (cursor) await new Promise((r) => setTimeout(r, 700));
      return json(route, cursor ? { items: [mockJob(1)], nextCursor: null } : { items: Array.from({ length: 20 }, (_, i) => mockJob(60 - i)), nextCursor: 'x' });
    });
    await page.reload();
    const more = page.getByRole('button', { name: 'Load more', exact: true });
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(more).toHaveAttribute('aria-busy', 'true');
    await expect(rows(page)).toHaveCount(21);
  });

  test('AC4 a client with no requests sees the empty message and Post request', async ({ page }) => {
    await newClient(page, C3);
    await expect(page.getByText("You haven't posted any requests yet.", { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post request', exact: true }).filter({ visible: true })).toBeVisible();
    const res = await api(page, 'GET', '/api/jobs/mine');
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });

  test('AC5 an invalid cursor is a 400 validation_failed naming cursor; unknown query parameters are ignored', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    for (const c of ['abc', 'AAAA', encodeURIComponent('{"a":1}'), 'x'.repeat(2000)]) {
      const res = await api(page, 'GET', `/api/jobs/mine?cursor=${c}`);
      expect(res.status, c.slice(0, 20)).toBe(400);
      expect(res.body.code).toBe('validation_failed');
      expect(Object.keys(res.body.errors ?? {}).join()).toMatch(/cursor/i);
    }
    expect((await api(page, 'GET', '/api/jobs/mine?foo=bar&pageSize=3')).status).toBe(200);
  });

  test('AC6 loading state while the list is slow, then the rows', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await mockList(page, async (_c, _n, route) => {
      await new Promise((r) => setTimeout(r, 1500));
      return json(route, { items: [mockJob(7)], nextCursor: null });
    });
    await page.reload();
    await expect(page.getByText('Loading your requests').first()).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
  });

  test('AC6 a failed list shows the error with Try again; Try again reloads', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await mockList(page, (_c, n, route) => (n === 1 ? route.fulfill({ status: 500, headers: CORS, body: '' }) : json(route, { items: [mockJob(8)], nextCursor: null })));
    await page.reload();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toHaveCount(0);
  });

  test('AC6 when Load more fails the loaded rows stay and Try again appears at the end; Try again loads the rest', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    let fails = 1;
    await mockList(page, (cursor, _n, route) => {
      if (cursor === null) return json(route, { items: Array.from({ length: 20 }, (_, i) => mockJob(60 - i)), nextCursor: 'x' });
      if (fails-- > 0) return route.fulfill({ status: 503, headers: CORS, body: '' });
      return json(route, { items: [mockJob(1)], nextCursor: null });
    });
    await page.reload();
    await page.getByRole('button', { name: 'Load more', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(rows(page)).toHaveCount(20);
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(rows(page)).toHaveCount(21);
  });

  test('AC6 Refresh reloads from the first page (a request posted elsewhere appears)', async ({ page }) => {
    await newClient(page, C3);
    insertJob(C3, { title: `${T} first` });
    await page.reload();
    await expect(rows(page).filter({ hasText: `${T} first` })).toBeVisible();
    insertJob(C3, { title: `${T} later` });
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(rows(page).filter({ hasText: `${T} later` })).toBeVisible();
  });

  test('phone width: long titles wrap without horizontal scroll; the row is a 44 px target', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, PETAR, /\/home$/);
    await mockList(page, (_c, _n, route) => json(route, { items: [mockJob(9, { title: 'Dishwasher '.repeat(12) + 'Averyveryverylongwordwithoutanybreaksatallthatkeepsgoing' })], nextCursor: null }));
    await page.reload();
    await expect(rows(page)).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    const box = await rows(page).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: 'e2e/artifacts/us-0057-list-dark-phone.png', fullPage: true });
  });
});
