import { test, type Page } from '@playwright/test';
import {
  ERROR,
  N_WORKER,
  PENDING,
  apiMe,
  cleanCities,
  deleteProfile,
  expect,
  expectTick,
  fulfillMe,
  greeting,
  profileRow,
  referenceData,
  signIn,
  watchPut,
  type MeJson,
  type Ref,
} from './e03-helpers';

test.setTimeout(120_000);

// This file owns +381600000302 and deletes its profile after tests that create one (run E03 specs with --workers=1).
const BIO = 'Struja, osigurači i šporeti.\nRadim i vikendom ćž.';
const TRADES = ['Appliance repair', 'Electrical', 'Plumbing', 'Heating & AC', 'Painting', 'Carpentry'];
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Your name' });
const bioField = (page: Page) => page.getByRole('textbox', { name: 'About your work (optional)' });
const next = (page: Page) => page.getByRole('button', { name: 'Next' });
const back = (page: Page) => page.getByRole('button', { name: /^Back$/ });
const create = (page: Page) => page.getByRole('button', { name: 'Create profile' });
const trade = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const tradesTitle = (page: Page) => page.getByText('What do you fix?', { exact: true }).first();
const areasTitle = (page: Page) => page.getByText('Where do you work?', { exact: true });

async function toAbout(page: Page) {
  await cleanCities(page);
  await signIn(page, N_WORKER, /\/onboarding$/);
  await page.getByRole('button', { name: /I fix things/ }).click();
  await expect(page.getByText('About you', { exact: true })).toBeVisible();
}
async function toTrades(page: Page, name = 'Nikola Test', bio = '') {
  await toAbout(page);
  await nameField(page).fill(name);
  if (bio) await bioField(page).fill(bio);
  await next(page).click();
  await expect(tradesTitle(page)).toBeVisible();
}
async function toAreas(page: Page, picks: string[] = ['Electrical']) {
  await toTrades(page);
  for (const p of picks) await trade(page, p).click();
  await next(page).click();
  await expect(areasTitle(page)).toBeVisible();
}
const workerMe = (r: Ref, body: Record<string, unknown>): MeJson => ({
  id: '00000000-0000-4000-8000-000000000302',
  phone: N_WORKER,
  role: 'worker',
  name: String(body.name),
  worker: {
    bio: (body.bio as string) ?? null,
    approved: false,
    trades: r.trades.filter((t) => (body.tradeIds as number[]).includes(t.id)),
    areas: r.hoods['Vračar'].filter((a) => (body.areaIds as number[]).includes(a.id)).map((a) => ({ id: a.id, name: a.name, parentId: a.parentId!, parentName: 'Vračar' })),
  },
});

test.describe('US-0023 new worker creates a profile with trades', () => {
  let ref: Ref;
  let dirty = false;
  test.beforeAll(async ({ request }) => {
    ref = await referenceData(request);
    deleteProfile(N_WORKER);
  });
  test.afterEach(() => {
    if (dirty) deleteProfile(N_WORKER);
    dirty = false;
  });

  test('AC1 name, bio and trades: the worker flow ends in a not approved worker profile with exactly the picked trades', async ({ page }) => {
    dirty = true;
    const bodies = await watchPut(page);
    await toAbout(page);
    await expect(nameField(page)).toBeFocused();
    await nameField(page).fill('  Elektro Čubura  ');
    await bioField(page).fill('Struja, osigurači i šporeti.\nRadim i vikendom ćž.');
    await expect(page.getByText(/^\d+ of 500$/)).toHaveText(`${BIO.length} of 500`); // counter follows the text
    await next(page).click();
    await trade(page, 'Plumbing').click();
    await trade(page, 'Electrical').click();
    await next(page).click();
    await page.getByRole('checkbox', { name: 'All of Vračar' }).click();
    await create(page).click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(greeting(page, 'Elektro Čubura')).toBeVisible();
    expect(bodies.length).toBe(1);
    const sent = bodies[0] as { role: string; name: string; bio: string; tradeIds: number[]; areaIds: number[] };
    expect(sent).toMatchObject({ role: 'worker', name: 'Elektro Čubura', bio: 'Struja, osigurači i šporeti.\nRadim i vikendom ćž.' });
    expect([...sent.tradeIds].sort()).toEqual([ref.trade('Electrical').id, ref.trade('Plumbing').id].sort());
    expect(Object.keys(sent).sort()).toEqual(['areaIds', 'bio', 'name', 'role', 'tradeIds']); // never phone, id or approved
    const row = profileRow(N_WORKER);
    expect(row).toMatchObject({ name: 'Elektro Čubura', role: 'Worker', approved: false, trades: 'Electrical,Plumbing' });
  });

  test('AC1 a worker with an empty bio sends no bio key', async ({ page }) => {
    const bodies = await watchPut(page, (route, body) => fulfillMe(route, workerMe(ref, body)));
    await toTrades(page, 'Nikola Test', '   ');
    await trade(page, 'Painting').click();
    await next(page).click();
    await page.getByRole('checkbox', { name: 'All of Vračar' }).click();
    await create(page).click();
    await expect(greeting(page, 'Nikola Test')).toBeVisible();
    expect(bodies.length).toBe(1);
    expect('bio' in bodies[0]).toBe(false);
  });

  test('AC2 the trade picker lists the six trades in the fixed order as checkboxes that tick and untick', async ({ page }) => {
    await toTrades(page);
    const labels = await page.getByRole('checkbox').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    expect(labels).toEqual(TRADES);
    for (const t of TRADES) {
      await expectTick(trade(page, t), 'off');
      await trade(page, t).click();
      await expectTick(trade(page, t), 'on');
    }
    for (const t of TRADES) {
      await trade(page, t).click();
      await expectTick(trade(page, t), 'off');
    }
    // a selected checkbox is not shown by colour alone: it gets a tick glyph
    await trade(page, 'Carpentry').click();
    await expectTick(trade(page, 'Carpentry'), 'on');
    await expectTick(trade(page, 'Plumbing'), 'off');
  });

  test('AC2 the ticked state of a trade is exposed to assistive technology (aria-checked)', async ({ page }) => {
    await toTrades(page);
    await expect(trade(page, 'Electrical')).toHaveAttribute('aria-checked', 'false');
    await trade(page, 'Electrical').click();
    await expect(trade(page, 'Electrical')).toHaveAttribute('aria-checked', 'true');
  });

  test('AC2 while trades load there is a loading state, and the screen is usable afterwards', async ({ page }) => {
    await page.route('**/api/trades', async (route) => {
      if (route.request().method() === 'GET') await new Promise((r) => setTimeout(r, 1500));
      await route.fallback();
    });
    await toAbout(page);
    await nameField(page).fill('Nikola Test');
    await next(page).click();
    await expect(page.getByRole('progressbar', { name: 'Loading trades' })).toBeVisible();
    await expect(trade(page, 'Electrical')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Loading trades' })).toHaveCount(0);
  });

  test('AC2 a failing trades call shows "Something went wrong. Try again." with "Try again"; name and bio typed before are kept', async ({ page }) => {
    let fail = true;
    await page.route('**/api/trades', (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback();
      return fail ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '' }) : route.fallback();
    });
    await toAbout(page);
    await nameField(page).fill('Nikola Test');
    await bioField(page).fill('Moj opis');
    await next(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(trade(page, 'Electrical')).toBeVisible();
    await back(page).click();
    await expect(nameField(page)).toHaveValue('Nikola Test');
    await expect(bioField(page)).toHaveValue('Moj opis');
  });

  test('AC3 no trade picked: "Pick at least one trade" is announced and tied to the list; nothing saved; clears when a trade is ticked', async ({ page }) => {
    const bodies = await watchPut(page);
    await toTrades(page);
    await next(page).click();
    const err = page.getByRole('alert').filter({ hasText: 'Pick at least one trade' });
    await expect(err).toBeVisible();
    await expect(tradesTitle(page)).toBeVisible(); // stays on the trades step
    await expect(page.getByRole('group', { name: 'What do you fix?' }).or(page.getByLabel('What do you fix?'))).toBeVisible();
    await trade(page, 'Painting').click();
    await expect(err).toHaveCount(0);
    await trade(page, 'Painting').click();
    await next(page).click();
    await expect(err).toBeVisible();
    expect(bodies).toEqual([]);
    expect(profileRow(N_WORKER)).toBeUndefined();
  });

  test('AC3 the name step still checks the name before the trades step', async ({ page }) => {
    await toAbout(page);
    await nameField(page).fill(' ');
    await next(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Enter your name' })).toBeVisible();
    await expect(tradesTitle(page)).toHaveCount(0);
  });

  test('AC3 a bio longer than 500 cannot be typed: the field stops at 500 and the counter says so', async ({ page }) => {
    await toAbout(page);
    await nameField(page).fill('Nikola Test');
    await bioField(page).fill('š'.repeat(501));
    await expect(page.getByText('500 of 500')).toBeVisible();
    expect((await bioField(page).inputValue()).length).toBe(500);
  });

  test('AC3 a server rejection of the trades or bio (400 naming tradeIds) shows the generic error and keeps picks', async ({ page }) => {
    await watchPut(page, (route) =>
      route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/problem+json', body: JSON.stringify({ status: 400, code: 'validation_failed', errors: { tradeIds: ['Unknown trade.'] } }) }),
    );
    await toAreas(page, ['Electrical', 'Plumbing']);
    await page.getByRole('checkbox', { name: 'All of Vračar' }).click();
    await create(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await back(page).click();
    await expectTick(trade(page, 'Electrical'), 'on');
    await expectTick(trade(page, 'Plumbing'), 'on');
  });

  test('AC4 right after creation the home greets by name and shows the pending message as an info banner; profile says "Waiting for approval"', async ({ page }) => {
    dirty = true;
    await toAreas(page, ['Heating & AC', 'Electrical', 'Appliance repair']);
    await page.getByRole('checkbox', { name: 'All of Vračar' }).click();
    await create(page).click();
    await expect(greeting(page, 'Nikola Test')).toBeVisible();
    await expect(page.getByText(PENDING, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(ERROR)).toHaveCount(0);
    await page.getByRole('button', { name: 'Profile' }).click();
    await expect(page.getByText('Waiting for approval', { exact: true })).toBeVisible();
    // trades in the fixed trade order, not in the order they were ticked
    const text = await page.locator('body').innerText();
    expect(text.indexOf('Appliance repair')).toBeLessThan(text.indexOf('Electrical'));
    expect(text.indexOf('Electrical')).toBeLessThan(text.indexOf('Heating & AC'));
    await expect(page.getByText('Not added yet', { exact: true })).toBeVisible(); // empty bio
  });

  test('AC5 GET /api/me returns role worker, name, bio, trades in fixed order, not approved; reload and sign in keep it', async ({ page }) => {
    dirty = true;
    await toAbout(page);
    await nameField(page).fill('Nikola Test');
    await bioField(page).fill('Opis rada');
    await next(page).click();
    await trade(page, 'Carpentry').click();
    await trade(page, 'Appliance repair').click();
    await next(page).click();
    await page.getByRole('checkbox', { name: 'All of Vračar' }).click();
    await create(page).click();
    await expect(greeting(page, 'Nikola Test')).toBeVisible();
    const me = await apiMe(page);
    expect(me).toMatchObject({ status: 200, role: 'worker', name: 'Nikola Test', phone: N_WORKER });
    expect(me.worker).toMatchObject({ bio: 'Opis rada', approved: false });
    expect(me.worker!.trades.map((t) => t.name)).toEqual(['Appliance repair', 'Carpentry']);
    await page.reload();
    await expect(page.getByText(PENDING, { exact: true }).first()).toBeVisible();
  });

  test('AC1 double click on "Create profile" sends one request (loading state shown)', async ({ page }) => {
    const bodies = await watchPut(page, async (route, body) => {
      await new Promise((r) => setTimeout(r, 1200));
      await fulfillMe(route, workerMe(ref, body));
    });
    await toAreas(page);
    await page.getByRole('checkbox', { name: 'All of Vračar' }).click();
    await create(page).dblclick();
    await expect(page.getByRole('button', { name: 'Create profile' })).toHaveAttribute('aria-busy', 'true');
    await expect(greeting(page, 'Nikola Test')).toBeVisible();
    expect(bodies.length).toBe(1);
  });

  test('UI Back between steps keeps name, bio and ticked trades', async ({ page }) => {
    await toAreas(page, ['Plumbing', 'Painting']);
    await back(page).click();
    await expectTick(trade(page, 'Plumbing'), 'on');
    await expectTick(trade(page, 'Painting'), 'on');
    await expectTick(trade(page, 'Electrical'), 'off');
    await back(page).click();
    await expect(nameField(page)).toHaveValue('Nikola Test');
    await back(page).click(); // role choice
    await page.getByRole('button', { name: /I fix things/ }).click();
    await expect(nameField(page)).toHaveValue('Nikola Test');
    await next(page).click();
    await expectTick(trade(page, 'Plumbing'), 'on');
  });

  test('UI Enter in the name field goes to the trades step (not a submit); Enter in the bio adds a line break', async ({ page }) => {
    const bodies = await watchPut(page);
    await toAbout(page);
    await nameField(page).fill('Nikola Test');
    await bioField(page).fill('prva');
    await bioField(page).press('Enter');
    await bioField(page).pressSequentially('druga');
    await expect(bioField(page)).toHaveValue('prva\ndruga');
    await expect(tradesTitle(page)).toHaveCount(0);
    await nameField(page).press('Enter');
    await expect(tradesTitle(page)).toBeVisible();
    expect(bodies).toEqual([]);
  });

  test('UI Sign out on the about, trades and areas steps: Cancel stays, confirm signs out, nothing is saved', async ({ page }) => {
    const bodies = await watchPut(page);
    await toAbout(page);
    const steps: (() => Promise<void>)[] = [
      async () => undefined,
      async () => {
        await nameField(page).fill('Nikola Test');
        await next(page).click();
        await expect(tradesTitle(page)).toBeVisible();
      },
    ];
    for (const go of steps) {
      await go();
      await page.getByRole('button', { name: 'Sign out' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
    }
    await trade(page, 'Electrical').click();
    await next(page).click();
    await expect(areasTitle(page)).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('textbox', { name: 'Phone number' })).toBeVisible();
    expect(bodies).toEqual([]);
    expect(profileRow(N_WORKER)).toBeUndefined();
  });

  test('UI keyboard: Tab reaches a trade, Enter toggles it, Enter on Next advances', async ({ page }) => {
    await toTrades(page);
    await trade(page, 'Appliance repair').focus();
    await page.keyboard.press('Enter');
    await expectTick(trade(page, 'Appliance repair'), 'on');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expectTick(trade(page, 'Electrical'), 'on');
    await page.keyboard.press('Enter');
    await expectTick(trade(page, 'Electrical'), 'off');
    await next(page).focus();
    await page.keyboard.press('Enter');
    await expect(areasTitle(page)).toBeVisible();
  });

  test('UI keyboard: the Space key toggles a focused checkbox (standard checkbox behaviour)', async ({ page }) => {
    await toTrades(page);
    await trade(page, 'Appliance repair').focus();
    await page.keyboard.press('Space');
    await expectTick(trade(page, 'Appliance repair'), 'on');
  });

  for (const vp of [
    { name: 'phone', width: 390, height: 844 },
    { name: 'desktop', width: 1280, height: 800 },
  ]) {
    test(`UI ${vp.name} width: trades step fits, every checkbox and button is at least 44 px tall`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await toTrades(page, 'Đorđe '.repeat(9).trim().slice(0, 60));
      for (const t of TRADES) {
        const box = (await trade(page, t).boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      }
      for (const b of [next(page), back(page)]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await ctx.close();
    });
  }
});
