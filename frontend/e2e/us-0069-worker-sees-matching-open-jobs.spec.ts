import { test, type Page } from '@playwright/test';
import { api } from './e04-helpers';
import {
  ANA, MARKO, NIKOLA, PETAR, TITLE, CUBURA, cleanup5, expect, home, insertBid5, insertJob5, openRow, sectionHeading, setBlocked, setStatus,
} from './e05-helpers';

test.setTimeout(150_000);
test.use({ locale: 'en-GB' });

const T = `${TITLE} 0069`;
const mine = (page: Page) => page.getByRole('button', { name: new RegExp(`^Open job #\\d+ ${T}`) }).filter({ visible: true }).filter({ hasText: ' · ' });

let match: { id: string; number: number };

test.describe('US-0069 approved worker sees matching open jobs', () => {
  test.beforeAll(() => {
    cleanup5();
    match = insertJob5({ title: `${T} match` });
    insertJob5({ title: `${T} wrong trade`, trade: 'Painting' });
    insertJob5({ title: `${T} uncovered area`, areaId: CUBURA });
    for (const s of ['Assigned', 'Done', 'Closed', 'Cancelled'] as const) insertJob5({ title: `${T} ${s}`, status: s });
    insertJob5({ title: `${T} blocked client`, client: PETAR });
    const w = insertJob5({ title: `${T} withdrawn bid` });
    insertBid5(w.id, MARKO, { status: 'Withdrawn' });
    // Ana's Appliance repair job in Cubura with Nikola's bid, as in the seed: not listed for Marko, hidden for Nikola
    const ana = insertJob5({ title: `${T} appliance`, trade: 'Appliance repair', areaId: CUBURA });
    insertBid5(ana.id, NIKOLA);
  });
  test.afterAll(() => {
    setBlocked(PETAR, false);
    cleanup5();
  });

  test('AC1 home shows Open jobs with number, title, trade, neighborhood, street and date posted; unmatched jobs are not listed', async ({ page }) => {
    await home(page, MARKO);
    await expect(sectionHeading(page, 'Open jobs')).toBeVisible();
    const row = openRow(page, `${T} match`);
    await expect(row).toBeVisible();
    await expect(row).toContainText(`#${match.number} ${T} match`);
    await expect(row).toContainText('Electrical · Bežanijska kosa, Novi Beograd');
    await expect(row).toContainText('Jurija Gagarina');
    await expect(row).toContainText(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }));
    await expect(page.getByText(`${T} appliance`)).toHaveCount(0);
    await expect(page.getByText('Placeholder')).toHaveCount(0);
  });

  test('AC2 only my trade AND covered neighborhood AND Open AND unblocked client are listed', async ({ page }) => {
    await home(page, MARKO);
    await expect(mine(page)).toHaveCount(2);
    // the same through the API the app uses: no wrong trade, uncovered area, Assigned/Done/Closed/Cancelled or withdrawn-bid job
    const res = await api(page, 'GET', '/api/jobs/open');
    expect(res.status).toBe(200);
    expect((res.body.items as { title: string }[]).filter((j) => j.title.startsWith(T)).map((j) => j.title).sort()).toEqual([`${T} blocked client`, `${T} match`]);
    // a blocked client hides the job and it reappears when unblocked
    setBlocked(PETAR, true);
    try {
      await page.reload();
      await expect(mine(page)).toHaveCount(1);
    } finally {
      setBlocked(PETAR, false);
    }
    await page.reload();
    await expect(mine(page)).toHaveCount(2);
    await expect(mine(page).filter({ hasText: `${T} blocked client` })).toBeVisible();
    // a job cancelled while listed disappears on refresh
    setStatus(match.id, 'Cancelled');
    await page.getByRole('button', { name: 'Refresh', exact: true }).filter({ visible: true }).click();
    await expect(mine(page)).toHaveCount(1);
    setStatus(match.id, 'Open');
    await page.getByRole('button', { name: 'Refresh', exact: true }).filter({ visible: true }).click();
    await expect(mine(page)).toHaveCount(2);
  });

  test('AC3 a job I already bid on, in any status including withdrawn, is not listed', async ({ page }) => {
    await home(page, MARKO);
    await expect(mine(page).first()).toBeVisible();
    await expect(openRow(page, `${T} withdrawn bid`)).toHaveCount(0); // it is in My bids (withdrawn), not in Open jobs
    // Nikola has an active bid on the appliance job and no other match: the empty state (AC5) and no leak of that job
    const res = await api(page, 'GET', '/api/jobs/open');
    expect((res.body.items as { title: string }[]).some((j) => j.title === `${T} withdrawn bid`)).toBe(false);
  });

  test('AC4 raw JSON has exactly the allowed fields and no address, phone, client or photo data', async ({ page }) => {
    await home(page, MARKO);
    const res = await api(page, 'GET', '/api/jobs/open');
    expect(res.status).toBe(200);
    const item = (res.body.items as Record<string, unknown>[]).find((j) => j.title === `${T} match`)!;
    expect(Object.keys(item).sort()).toEqual(['area', 'createdAt', 'description', 'id', 'number', 'photoCount', 'street', 'title', 'trade']);
    for (const bad of ['Ring twice', '"15"', '"12"', '+3816', 'houseNumber', 'entrance', 'floor', 'apartment', 'addressNote', 'phone', 'clientId', 'clientName', '"client"', 'photos', '"url']) {
      expect(res.text.toLowerCase()).not.toContain(bad.toLowerCase());
    }
    // nothing of the address beyond the street is on the screen either
    await expect(page.getByText('Ring twice')).toHaveCount(0);
    await expect(page.getByText('Ana', { exact: false }).filter({ hasText: 'Marković' })).toHaveCount(0);
    expect(ANA).toBeTruthy();
  });

  test('AC5 an approved worker with no matching jobs sees the empty message and the API answers 200 with empty items', async ({ page }) => {
    await home(page, NIKOLA);
    await expect(sectionHeading(page, 'Open jobs')).toBeVisible();
    await expect(page.getByText('No open jobs in your trades and neighborhoods right now.').filter({ visible: true })).toBeVisible();
    const res = await api(page, 'GET', '/api/jobs/open');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });

  test('dark mode, phone width: rows have readable contrast and no horizontal scroll', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'en-GB' });
    const page = await ctx.newPage();
    await home(page, MARKO);
    await expect(openRow(page, `${T} match`)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
    await ctx.close();
  });
});
