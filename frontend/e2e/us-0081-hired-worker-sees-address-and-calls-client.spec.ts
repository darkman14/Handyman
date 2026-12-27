import { test, type Page } from '@playwright/test';
import {
  ANA, JELENA, MARKO, NIKOLA, PETAR, SECRET_KEYS, T6, api, bid6, callButton, cleanup6, expect, hire6, home, insertJob5, job6, nextJobJson, setBlocked, sql, text, userContext, type J6,
  CUBURA,
} from './e06-helpers';

test.setTimeout(240_000);

const P = '0081';
const jobs: Record<string, J6> = {};
const bids: Record<string, Record<string, string>> = {};
const title = (k: string) => `${T6} ${P} ${k}`;
const LONG_NOTE = `Ring twice. ${'The gate code is 1234 and the dog is friendly. '.repeat(6)}`.trim();
const myBidsOpen = (page: Page, k: string) => page.getByRole('button', { name: `Open job #${jobs[k].number} ${title(k)}`, exact: true }).filter({ visible: true });
const heading = (page: Page, k: string) => page.getByRole('heading', { name: `#${jobs[k].number} ${title(k)}` }).filter({ visible: true });
const keysDeep = (o: unknown, acc: string[] = []): string[] => {
  if (Array.isArray(o)) o.forEach((v) => keysDeep(v, acc));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) (acc.push(k), keysDeep(v, acc));
  return acc;
};

test.describe('US-0081 hired worker sees the full address and calls the client', () => {
  test.beforeAll(() => {
    cleanup6(P);
    setBlocked(PETAR, false);
    setBlocked(JELENA, false);
    const mk = (k: string, status: 'Assigned' | 'Done' | 'Closed' | 'Cancelled', extra: Record<string, unknown> = {}) => {
      jobs[k] = job6(`${P} ${k}`, { status: status === 'Closed' || status === 'Cancelled' ? 'Done' : status, ...extra });
      bids[k] = { jelena: bid6(jobs[k].id, JELENA, { minutesAgo: 5 }), nikola: bid6(jobs[k].id, NIKOLA, { minutesAgo: 6 }), marko: bid6(jobs[k].id, MARKO, { status: 'Withdrawn' }) };
      hire6(jobs[k].id, bids[k].jelena, status === 'Done' || status === 'Closed' || status === 'Cancelled' ? 'Done' : 'Assigned');
      if (status === 'Closed' || status === 'Cancelled') sql(`update app.jobs set status = '${status}' where id = '${jobs[k].id}' returning id`);
    };
    mk('full', 'Assigned');
    sql(`update app.jobs set address_note = '${LONG_NOTE}' where id = '${jobs.full.id}' returning id`);
    jobs.live = job6(`${P} live`);
    bids.live = { jelena: bid6(jobs.live.id, JELENA, { minutesAgo: 5 }), nikola: bid6(jobs.live.id, NIKOLA, { minutesAgo: 6 }) };
    mk('sparse', 'Assigned');
    sql(`update app.jobs set entrance = null, floor = null, apartment = null, address_note = null where id = '${jobs.sparse.id}' returning id`);
    mk('done', 'Done');
    mk('closed', 'Closed');
    mk('cancelled', 'Cancelled');
    jobs.petar = insertJob5({ title: title('petar'), client: PETAR, trade: 'Appliance repair', areaId: CUBURA, status: 'Assigned' });
    bids.petar = { jelena: bid6(jobs.petar.id, JELENA) };
    hire6(jobs.petar.id, bids.petar.jelena);
  });
  test.afterAll(() => {
    setBlocked(PETAR, false);
    setBlocked(JELENA, false);
    cleanup6(P);
  });

  test('AC1 Jelena opens the hired job from My bids: badge, full address, only the existing lines, note, client name, phone, "Call Ana", "Your bid" Hired; the JSON has the fields', async ({ page }) => {
    await home(page, JELENA);
    await expect(page.getByText('Hired', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    const got = nextJobJson(page, jobs.full.id);
    await myBidsOpen(page, 'full').click();
    const r = await got;
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ street: 'Njegoševa', houseNumber: '15', entrance: 'B', floor: '3', apartment: '12', client: { name: 'Ana Marković', phone: '+381600000201' } });
    expect(r.json.addressNote).toBe(LONG_NOTE);
    await expect(heading(page, 'full')).toBeVisible();
    await expect(text(page, "You're hired")).toBeVisible();
    await expect(text(page, 'Njegoševa 15')).toBeVisible();
    await expect(text(page, 'Entrance B, floor 3, apartment 12')).toBeVisible();
    await expect(text(page, 'Čubura, Vračar')).toBeVisible();
    await expect(text(page, LONG_NOTE)).toBeVisible();
    await expect(text(page, 'Client: Ana Marković')).toBeVisible();
    await expect(text(page, '+381 60 000 0201')).toBeVisible();
    const call = callButton(page, 'Ana');
    await expect(call).toHaveAccessibleName('Call Ana, +381 60 000 0201');
    await expect(call).toContainText('Call Ana');
    await expect(call).toHaveAttribute('href', 'tel:+381600000201');
    expect((await call.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole('heading', { name: 'Your bid' }).filter({ visible: true })).toBeVisible();
    await expect(text(page, 'Hired')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send bid', exact: true }).filter({ visible: true })).toHaveCount(0);
    // reload keeps the full address
    await page.reload();
    await expect(text(page, 'Njegoševa 15')).toBeVisible();
  });

  test('flow: the job page opened before the hire shows the full address when opened again after it (no reload)', async ({ page }) => {
    await home(page, JELENA);
    await myBidsOpen(page, 'live').click();
    await expect(heading(page, 'live')).toBeVisible();
    await expect(text(page, 'Waiting for the client')).toBeVisible();
    await expect(text(page, 'Njegoševa 15')).toHaveCount(0);
    await page.goBack();
    hire6(jobs.live.id, bids.live.jelena);
    await page.reload();
    await myBidsOpen(page, 'live').click();
    await expect(text(page, "You're hired")).toBeVisible();
    await expect(text(page, 'Njegoševa 15')).toBeVisible();
  });

  test('AC1 a job with no entrance, floor, apartment or note shows no empty line', async ({ page }) => {
    await home(page, JELENA);
    await page.goto(`/jobs/${jobs.sparse.id}`);
    await expect(text(page, 'Njegoševa 15')).toBeVisible();
    await expect(text(page, /Entrance|floor|apartment/i, false)).toHaveCount(0);
    await expect(text(page, 'Čubura, Vračar')).toBeVisible();
    await expect(text(page, 'Client: Ana Marković')).toBeVisible();
    const addr = await page.getByRole('heading', { name: 'Address', exact: true }).filter({ visible: true }).locator('xpath=..').innerText();
    expect(addr.split('\n').map((l) => l.trim()).filter(Boolean)).toEqual(['Address', 'Njegoševa 15', 'Čubura, Vračar']);
  });

  test('AC2 "Call Ana" on web: the page stays, the number stays visible and selectable, no error is shown', async ({ page }) => {
    await home(page, JELENA);
    await page.goto(`/jobs/${jobs.full.id}`);
    const call = callButton(page, 'Ana');
    await expect(call).toBeVisible();
    const before = page.url();
    const nav: string[] = [];
    page.on('framenavigated', (f) => nav.push(f.url()));
    await call.click();
    await page.waitForTimeout(500);
    expect(page.url()).toBe(before);
    await expect(text(page, '+381 60 000 0201')).toBeVisible();
    await expect(text(page, /Couldn't open the dialer/, false)).toHaveCount(0);
    const userSelect = await text(page, '+381 60 000 0201').evaluate((el) => getComputedStyle(el).userSelect);
    expect(userSelect).not.toBe('none');
    // the tel: target
    const href = await call.evaluate((el) => (el.closest('a') as HTMLAnchorElement | null)?.getAttribute('href') ?? null);
    test.info().annotations.push({ type: 'observation', description: `nav=${JSON.stringify(nav)} anchor href=${href}` });
  });

  test('AC3 a rejected and a withdrawn bidder see street and neighborhood only, "Your bid" Not selected / Withdrawn, and no secret keys in the JSON', async ({ page, browser }) => {
    await home(page, NIKOLA);
    const got = nextJobJson(page, jobs.full.id);
    await myBidsOpen(page, 'full').click();
    const r = await got;
    expect(r.status).toBe(200);
    expect(keysDeep(r.json).filter((k) => SECRET_KEYS.includes(k))).toEqual([]);
    expect(r.text).not.toMatch(/Ring twice|gate code|Ana Marković|\+3816000002/);
    await expect(heading(page, 'full')).toBeVisible();
    await expect(text(page, 'Njegoševa')).toBeVisible();
    await expect(text(page, 'Čubura, Vračar')).toBeVisible();
    await expect(text(page, /Njegoševa 15|Entrance|Client:|Call Ana|You're hired/, false)).toHaveCount(0);
    await expect(text(page, 'Worker hired')).toBeVisible();
    await expect(text(page, 'Not selected')).toBeVisible();
    await expect(callButton(page, 'Ana')).toHaveCount(0);
    const m = await userContext(browser, MARKO);
    try {
      const g2 = nextJobJson(m.page, jobs.full.id);
      await myBidsOpen(m.page, 'full').click();
      const r2 = await g2;
      expect(keysDeep(r2.json).filter((k) => SECRET_KEYS.includes(k))).toEqual([]);
      await expect(text(m.page, 'Withdrawn')).toBeVisible();
      await expect(text(m.page, /Njegoševa 15|Client:|You're hired/, false)).toHaveCount(0);
    } finally {
      await m.ctx.close();
    }
  });

  test('AC4 Done: Jelena keeps the full address and client contact with badge "Finished"; Closed and Cancelled fall back to street only with no client', async ({ page }) => {
    await home(page, JELENA);
    let got = nextJobJson(page, jobs.done.id);
    await page.goto(`/jobs/${jobs.done.id}`);
    let r = await got;
    expect(r.json.houseNumber).toBe('15');
    expect(r.json.client.phone).toBe('+381600000201');
    await expect(text(page, 'Finished')).toBeVisible();
    await expect(text(page, 'Njegoševa 15')).toBeVisible();
    await expect(text(page, 'Client: Ana Marković')).toBeVisible();
    await expect(callButton(page, 'Ana')).toBeVisible();
    for (const [k, badge] of [['closed', 'Closed'], ['cancelled', 'Cancelled']] as const) {
      got = nextJobJson(page, jobs[k].id);
      await page.goto(`/jobs/${jobs[k].id}`);
      r = await got;
      expect(keysDeep(r.json).filter((x) => SECRET_KEYS.includes(x)), k).toEqual([]);
      await expect(text(page, badge), k).toBeVisible();
      await expect(text(page, 'Njegoševa'), k).toBeVisible();
      await expect(text(page, /Njegoševa 15|Client:|Entrance/, false), k).toHaveCount(0);
      await expect(callButton(page, 'Ana'), k).toHaveCount(0);
    }
  });

  test('AC5 My bids and Open jobs never carry the address or phones; Ana\'s job answers never carry Nikola\'s phone', async ({ page, browser }) => {
    await home(page, JELENA);
    for (const path of ['/api/bids/mine', '/api/jobs/open']) {
      const r = await api(page, 'GET', path);
      expect(r.status, path).toBe(200);
      expect(keysDeep(r.body).filter((k) => SECRET_KEYS.includes(k)), path).toEqual([]);
      expect(r.text, path).not.toMatch(/Ring twice|gate code|Ana Marković|\+3816000002/);
    }
    const mine = await api(page, 'GET', '/api/bids/mine');
    expect(JSON.stringify(mine.body)).toContain(jobs.full.id);
    const ana = await userContext(browser, ANA);
    try {
      const list = await api(ana.page, 'GET', '/api/jobs/mine');
      expect(list.status).toBe(200);
      expect(list.text).not.toMatch(/\+381600000103|\+381600000101|phone/i);
      const one = await api(ana.page, 'GET', `/api/jobs/${jobs.full.id}`);
      expect(one.text).not.toMatch(/\+381600000103|\+381600000101/);
      expect(one.body.bids.filter((b: any) => 'workerPhone' in b).map((b: any) => b.workerName)).toEqual(['Jelena Petrović']);
    } finally {
      await ana.ctx.close();
    }
  });

  test('blocked client: the hired worker gets the same "We couldn\'t find this job." as for any blocked client; a blocked worker gets 403 user_blocked', async ({ page }) => {
    await home(page, JELENA);
    setBlocked(PETAR, true);
    try {
      await page.goto(`/jobs/${jobs.petar.id}`);
      await expect(text(page, "We couldn't find this job.")).toBeVisible();
    } finally {
      setBlocked(PETAR, false);
    }
    setBlocked(JELENA, true);
    try {
      const r = await api(page, 'GET', `/api/jobs/${jobs.full.id}`);
      expect([r.status, r.body.code]).toEqual([403, 'user_blocked']);
    } finally {
      setBlocked(JELENA, false);
    }
  });

  test('phone width, dark mode and a long address note: no horizontal scroll, Call button 44 px (screenshot in e2e/artifacts)', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:8081', viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await home(page, JELENA);
    await page.goto(`/jobs/${jobs.full.id}`);
    await expect(heading(page, 'full')).toBeVisible();
    await expect(callButton(page, 'Ana')).toBeVisible();
    await page.screenshot({ path: 'e2e/artifacts/us-0081-hired-dark-phone.png', fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    expect((await callButton(page, 'Ana').boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await ctx.close();
  });
});
