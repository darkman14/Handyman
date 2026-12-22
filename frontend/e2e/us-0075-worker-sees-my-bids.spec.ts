import { test, type Page } from '@playwright/test';
import { api } from './e04-helpers';
import { type Job5,
  ANA, CUBURA, ERROR, IVANA, JELENA, MARKO, NIKOLA, PETAR, STEFAN, TITLE, cleanup5, expect, failWith, hire, home, insertBid5, insertJob5, insertManyBids, insertManyJobs, sectionHeading,
  setBlocked, setStatus,
} from './e05-helpers';

test.setTimeout(180_000);
test.use({ locale: 'en-GB' });

const T = `${TITLE} 0075`;
const iso = (daysAhead: number, h: number, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const mainText = async (page: Page) => (await page.locator('body').innerText()).replace(/\r/g, '');
/** The text block of one My bids card: from "#n title" to the next "#n " line. */
const block = (text: string, title: string) => {
  const parts = text.split(/\n(?=#\d+ )/);
  return parts.find((p) => p.startsWith('#') && p.includes(` ${title}\n`)) ?? parts.find((p) => p.includes(title)) ?? '';
};

const nums: Record<string, number> = {};

test.describe('US-0075 worker sees My bids', () => {
  test.beforeAll(() => {
    cleanup5();
    // Jelena: active bid on Ana's open job (newest) and accepted bid on Ivana's Done job
    const ana = insertJob5({ title: `${T} jelena active`, trade: 'Appliance repair', areaId: CUBURA, street: 'Njegoševa' });
    nums.jActive = ana.number;
    insertBid5(ana.id, JELENA, { minutesAgo: 5, start: iso(1, 10), end: iso(1, 12), fee: 1500, rate: 2500, note: 'Same day if you call.' });
    const done = insertJob5({ title: `${T} jelena done`, client: IVANA, trade: 'Appliance repair', areaId: CUBURA, status: 'Done' });
    nums.jDone = done.number;
    hire(done.id, insertBid5(done.id, JELENA, { minutesAgo: 600, start: iso(-3, 9), end: iso(-3, 11), fee: 0, rate: 3000, note: null }));
    // Nikola: every state
    const mk = (k: string, o: Omit<Job5, 'title'>, bid: Parameters<typeof insertBid5>[2]) => {
      const j = insertJob5({ title: `${T} ${k}`, trade: 'Plumbing', areaId: CUBURA, ...o });
      nums[k] = j.number;
      return { j, id: insertBid5(j.id, NIKOLA, bid) };
    };
    mk('open', {}, { minutesAgo: 1, start: iso(1, 10), end: iso(1, 12) });
    mk('overnight', {}, { minutesAgo: 2, start: iso(1, 23), end: iso(2, 1) });
    const a = mk('assigned', { status: 'Assigned' }, { minutesAgo: 3 });
    hire(a.j.id, a.id, 'Assigned');
    mk('rejected', { status: 'Assigned' }, { status: 'Rejected', minutesAgo: 4 });
    mk('withdrawn', {}, { status: 'Withdrawn', minutesAgo: 5 });
    mk('cancelled', { status: 'Cancelled' }, { minutesAgo: 6 });
    mk('blocked', { client: PETAR }, { minutesAgo: 7 });
    // 25 jobs with Stefan's bids (pending worker: My bids is allowed)
    insertManyJobs(25, `${T} paging`, { trade: 'Painting', areaId: CUBURA });
    insertManyBids(STEFAN, `${T} paging`);
  });
  test.afterAll(() => {
    setBlocked(PETAR, false);
    cleanup5();
  });

  test('AC1 Jelena sees both bids newest first with title, trade, neighborhood, street, window, fees and status', async ({ page }) => {
    await home(page, JELENA);
    await expect(sectionHeading(page, 'My bids')).toBeVisible();
    await expect(page.getByText(`${T} jelena done`, { exact: false }).filter({ visible: true }).first()).toBeVisible();
    const text = await mainText(page);
    const active = block(text, `${T} jelena active`);
    const done = block(text, `${T} jelena done`);
    expect(text.indexOf(active)).toBeLessThan(text.indexOf(done));
    expect(active).toContain(`#${nums.jActive} ${T} jelena active`);
    expect(active).toContain('Appliance repair · Čubura, Vračar');
    expect(active).toContain('Njegoševa');
    expect(active).toContain(`Arrives ${shortDate(iso(1, 10))}, 10:00–12:00`);
    expect(active).toContain('Diagnostic 1,500 RSD · 2,500 RSD/h');
    expect(active).toContain('Same day if you call.');
    expect(active).toContain('Waiting for the client');
    expect(done).toContain('Hired');
    expect(done).toContain('Diagnostic 0 RSD · 3,000 RSD/h');
    expect(done).not.toContain('Withdraw bid');
    expect(done).toContain('Jurija Gagarina'); // street only
  });

  test('AC1 the window of an overnight bid shows both dates, a same-day window one date', async ({ page }) => {
    await home(page, NIKOLA);
    await expect(page.getByText(`${T} overnight`, { exact: false }).filter({ visible: true }).first()).toBeVisible();
    const text = await mainText(page);
    expect(block(text, `${T} overnight`)).toContain(`Arrives ${shortDate(iso(1, 23))}, 23:00 to ${shortDate(iso(2, 1))}, 01:00`);
    expect(block(text, `${T} open`)).toContain(`Arrives ${shortDate(iso(1, 10))}, 10:00–12:00`);
  });

  test('AC2 labels: Waiting for the client, Hired, Not selected, Withdrawn, Job cancelled; a blocked client hides the bid until unblocked', async ({ page }) => {
    await home(page, NIKOLA);
    await expect(page.getByText(`${T} open`, { exact: false }).filter({ visible: true }).first()).toBeVisible();
    const text = await mainText(page);
    const expected: Record<string, string> = {
      open: 'Waiting for the client', assigned: 'Hired', rejected: 'Not selected', withdrawn: 'Withdrawn', cancelled: 'Job cancelled',
    };
    for (const [k, label] of Object.entries(expected)) {
      const b = block(text, `${T} ${k}`);
      expect(b, k).toContain(label);
      expect(b.includes('Withdraw bid'), `${k} withdraw button`).toBe(k === 'open' || k === 'overnight' ? true : false);
    }
    expect(text).toContain(`${T} blocked`);
    setBlocked(PETAR, true);
    try {
      await page.reload();
      await expect(page.getByText(`${T} open`, { exact: false }).filter({ visible: true }).first()).toBeVisible();
      expect(await mainText(page)).not.toContain(`${T} blocked`);
    } finally {
      setBlocked(PETAR, false);
    }
    await page.reload();
    await expect(page.getByText(`${T} blocked`, { exact: false }).filter({ visible: true }).first()).toBeVisible();
  });

  test('AC3 the raw JSON has no house number, entrance, floor, apartment, address note or client phone or name, and only my bids', async ({ page }) => {
    await home(page, NIKOLA);
    const res = await api(page, 'GET', '/api/bids/mine');
    expect(res.status).toBe(200);
    const items = res.body.items as { jobTitle: string; id: string }[];
    expect(items.length).toBeGreaterThan(5);
    for (const bad of ['Ring twice', 'houseNumber', 'entrance', 'floor', 'apartment', 'addressNote', 'phone', '+3816', 'clientName', '"client"', 'Marković']) {
      expect(res.text.toLowerCase(), bad).not.toContain(bad.toLowerCase());
    }
    expect(items.some((i) => i.jobTitle.includes('jelena'))).toBe(false);
    await expect(page.getByText('Ring twice')).toHaveCount(0);
    expect(ANA).toBeTruthy();
  });

  test('AC4 25 bids: 20 then Load more gives 5, no duplicates; an invalid or foreign cursor is 400 naming cursor', async ({ page, browser }) => {
    await home(page, STEFAN);
    await expect(page.getByText(`${T} paging`, { exact: false }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(new RegExp(`^#\\d+ ${T} paging \\d+$`)).filter({ visible: true })).toHaveCount(20);
    const more = page.getByRole('button', { name: 'Load more', exact: true }).filter({ visible: true });
    await more.click();
    await expect(page.getByText(new RegExp(`^#\\d+ ${T} paging \\d+$`)).filter({ visible: true })).toHaveCount(25);
    await expect(more).toHaveCount(0);
    const heads = await page.getByText(new RegExp(`^#\\d+ ${T} paging \\d+$`)).evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => e.textContent!.replace(/^#\d+ /, '')));
    expect(heads).toEqual(Array.from({ length: 25 }, (_, i) => `${T} paging ${String(i + 1).padStart(2, '0')}`));
    // API: cursors
    const p1 = await api(page, 'GET', '/api/bids/mine');
    expect(p1.body.items).toHaveLength(20);
    const p2 = await api(page, 'GET', `/api/bids/mine?cursor=${encodeURIComponent(p1.body.nextCursor)}`);
    expect(p2.body.items).toHaveLength(5);
    expect(p2.body.nextCursor).toBeNull();
    const ctx = await browser.newContext();
    const ana = await ctx.newPage();
    await home(ana, ANA);
    const foreign = (await api(ana, 'GET', '/api/jobs/mine')).body.nextCursor as string; // Ana owns the 25 jobs
    await ctx.close();
    for (const c of ['abc', foreign]) {
      const r = await api(page, 'GET', `/api/bids/mine?cursor=${encodeURIComponent(c)}`);
      expect(r.status, c).toBe(400);
      expect(r.body.code).toBe('validation_failed');
      expect(JSON.stringify(r.body)).toContain('cursor');
    }
  });

  test('AC5 empty state, loading and error with Try again', async ({ page }) => {
    let mode: 'slow' | 'fail' | 'real' = 'slow';
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route('**/api/bids/mine**', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      if (mode === 'slow') {
        await gate;
        return failWith(route, 500);
      }
      if (mode === 'fail') return failWith(route, 500);
      return route.fallback();
    });
    await home(page, MARKO);
    await expect(page.getByText('Loading your bids').first()).toBeVisible();
    release();
    await expect(page.getByText(ERROR).filter({ visible: true })).toBeVisible();
    mode = 'real';
    await page.getByRole('button', { name: 'Try again', exact: true }).filter({ visible: true }).click();
    await expect(page.getByText("You haven't sent any bids yet.").filter({ visible: true })).toBeVisible();
    const res = await api(page, 'GET', '/api/bids/mine');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
    // Refresh keeps working
    await page.getByRole('button', { name: 'Refresh', exact: true }).filter({ visible: true }).click();
    await expect(page.getByText("You haven't sent any bids yet.").filter({ visible: true })).toBeVisible();
    expect(setStatus).toBeTruthy();
  });
});
