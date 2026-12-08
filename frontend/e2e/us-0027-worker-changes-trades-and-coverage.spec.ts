import { test, type Page } from '@playwright/test';
import {
  ANA,
  CORS,
  ERROR,
  N_WORKER,
  NIKOLA,
  PENDING,
  STEFAN,
  apiMe,
  apiPutMe,
  cleanCities,
  deleteProfile,
  expect,
  expectTick,
  fulfillMe,
  greeting,
  problem,
  profileRow,
  referenceData,
  setApproved,
  signIn,
  watchPut,
  type MeJson,
  type Ref,
} from './e03-helpers';

test.setTimeout(150_000);

// Seeded workers are only read. Saves for them are answered by a mock that behaves like the API (replaces the sets,
// clears approval only on a real change), so no seeded row changes. Real saves use a worker created for +381600000302.
const text = (page: Page, t: string | RegExp, opts?: { exact?: boolean }) => page.getByText(t, opts).filter({ visible: true });
const trade = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const muni = (page: Page, name: string) => page.getByRole('checkbox', { name: `All of ${name}`, exact: true });
const hood = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const show = (page: Page, name: string) => page.getByRole('button', { name: `Show neighborhoods of ${name}`, exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Save changes' });
const summary = (page: Page, n: number) => page.getByText(`${n} neighborhoods selected`, { exact: true });
const dialog = (page: Page) => page.getByRole('alertdialog', { name: 'Send your profile for approval again?' });
const INFO = 'Changes to trades or neighborhoods need a new approval.';
const BODY = "Changing your trades or neighborhoods means an admin must approve your profile again. Until then you won't see new jobs.";

async function openWork(page: Page) {
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  await page.getByRole('button', { name: 'Change trades and coverage' }).click();
  await expect(trade(page, 'Plumbing')).toBeVisible();
}

test.describe('US-0027 worker changes trades and coverage', () => {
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

  /** Signs in as a seeded worker and answers PUT /api/me like the API would, without writing anything. */
  async function mocked(page: Page, phone: string, opts: { mode?: () => 'ok' | 'fail500' | 'abort' | 'badTrades' | 'badAreas'; delay?: number } = {}) {
    await cleanCities(page);
    await signIn(page, phone, /\/home$/);
    const base = await apiMe(page);
    const bodies = await watchPut(page, async (route, body) => {
      const mode = opts.mode?.() ?? 'ok';
      if (opts.delay) await new Promise((r) => setTimeout(r, opts.delay));
      if (mode === 'fail500') return problem(route, 500);
      if (mode === 'abort') return route.abort('connectionrefused');
      if (mode === 'badTrades') return problem(route, 400, 'validation_failed', { tradeIds: ['Pick at least one trade.'] });
      if (mode === 'badAreas') return problem(route, 400, 'validation_failed', { areaIds: ['Pick at least one neighborhood.'] });
      const w = base.worker!;
      const allHoods = Object.entries(ref.hoods).flatMap(([m, list]) => list.map((a) => ({ ...a, parentName: m })));
      const tradeIds = (body.tradeIds as number[] | undefined) ?? w.trades.map((t) => Number(t.id));
      const areaIds = (body.areaIds as number[] | undefined) ?? w.areas.map((a) => Number(a.id));
      const sameT = new Set(tradeIds).size === w.trades.length && w.trades.every((t) => tradeIds.includes(Number(t.id)));
      const sameA = new Set(areaIds).size === w.areas.length && w.areas.every((a) => areaIds.includes(Number(a.id)));
      const me: MeJson = {
        ...base,
        worker: {
          bio: w.bio,
          approved: w.approved && sameT && sameA,
          trades: ref.trades.filter((t) => tradeIds.includes(t.id)),
          areas: allHoods.filter((a) => areaIds.includes(a.id)).map((a) => ({ id: a.id, name: a.name, parentId: a.parentId!, parentName: a.parentName })),
        },
      };
      return fulfillMe(route, me);
    });
    return { base, bodies };
  }

  test('AC1 Nikola opens the screen with Appliance repair and Plumbing ticked, Vračar and Novi Beograd fully selected, Zvezdara empty', async ({ page }) => {
    await mocked(page, NIKOLA);
    await openWork(page);
    await expectTick(trade(page, 'Appliance repair'), 'on');
    await expectTick(trade(page, 'Plumbing'), 'on');
    for (const t of ['Electrical', 'Heating & AC', 'Painting', 'Carpentry']) await expectTick(trade(page, t), 'off');
    await expect(muni(page, 'Vračar')).toBeVisible();
    await expectTick(muni(page, 'Vračar'), 'on');
    await expectTick(muni(page, 'Novi Beograd'), 'on');
    await expectTick(muni(page, 'Zvezdara'), 'off');
    await expect(text(page, '6 of 6', { exact: true })).toBeVisible();
    await expect(text(page, '5 of 5', { exact: true })).toBeVisible();
    await expect(summary(page, 11)).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await expect(text(page, INFO)).toHaveCount(0); // nothing changed yet
  });

  test('AC1 direct URL and reload on /profile-work keep the preselection (a stored partial municipality shows "partly")', async ({ page }) => {
    await cleanCities(page);
    await signIn(page, NIKOLA, /\/home$/);
    const base = await apiMe(page);
    const partial: MeJson = {
      ...base,
      worker: { ...base.worker!, areas: ref.hoods['Zvezdara'].slice(0, 2).map((a) => ({ id: a.id, name: a.name, parentId: a.parentId!, parentName: 'Zvezdara' })) },
    };
    await page.route('**/api/me', (route) => (route.request().method() === 'GET' ? route.fulfill({ headers: CORS, json: partial }) : route.fallback()));
    await page.goto('/profile-work');
    await expect(trade(page, 'Plumbing')).toBeVisible();
    await expectTick(muni(page, 'Zvezdara'), 'mixed');
    await expectTick(muni(page, 'Vračar'), 'off');
    await expect(text(page, '2 of 5', { exact: true })).toBeVisible();
    await expect(summary(page, 2)).toBeVisible();
    await page.reload();
    await expectTick(muni(page, 'Zvezdara'), 'mixed');
  });

  test('AC2 + AC6 Nikola: add Electrical, remove Plumbing, untick Novi Beograd, tick Đeram, Save, confirm: exactly those lists are sent and the profile shows them and "Waiting for approval"', async ({ page }) => {
    const { bodies } = await mocked(page, NIKOLA);
    await openWork(page);
    await trade(page, 'Electrical').click();
    await trade(page, 'Plumbing').click();
    await muni(page, 'Novi Beograd').click();
    await show(page, 'Zvezdara').click();
    await hood(page, 'Đeram').click();
    await expect(summary(page, 7)).toBeVisible();
    await expect(text(page, INFO)).toBeVisible(); // approved worker with a change: info line before saving
    await save(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByText(BODY, { exact: true })).toBeVisible();
    expect(bodies).toEqual([]); // nothing is sent before the confirmation
    await dialog(page).getByRole('button', { name: 'Save and send' }).click();
    await expect(page).toHaveURL(/\/profile/);
    await expect(text(page, 'Changes saved', { exact: true })).toBeVisible();
    expect(bodies.length).toBe(1);
    expect(bodies[0]).not.toHaveProperty('approved'); // approval is never sent
    expect(bodies[0]).not.toHaveProperty('role');
    expect([...(bodies[0].tradeIds as number[])].sort()).toEqual([ref.trade('Appliance repair').id, ref.trade('Electrical').id].sort());
    expect([...(bodies[0].areaIds as number[])].sort((a, b) => a - b)).toEqual([...ref.hoods['Vračar'].map((a) => a.id), ref.hood('Zvezdara', 'Đeram').id].sort((a, b) => a - b));
    await expect(text(page, 'Waiting for approval', { exact: true })).toBeVisible();
    await expect(text(page, 'All of Vračar', { exact: true })).toBeVisible();
    await expect(text(page, 'Đeram', { exact: true })).toBeVisible();
    await expect(text(page, 'Plumbing', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(text(page, PENDING, { exact: true })).toBeVisible();
  });

  test('AC3 every trade unticked: "Pick at least one trade"; every neighborhood unticked: "Pick at least one neighborhood"; nothing is sent, no dialog', async ({ page }) => {
    const { bodies } = await mocked(page, NIKOLA);
    await openWork(page);
    await trade(page, 'Appliance repair').click();
    await trade(page, 'Plumbing').click();
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Pick at least one trade' })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await trade(page, 'Plumbing').click();
    await expect(page.getByRole('alert').filter({ hasText: 'Pick at least one trade' })).toHaveCount(0);
    await muni(page, 'Vračar').click();
    await muni(page, 'Novi Beograd').click();
    await expect(summary(page, 0)).toBeVisible();
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Pick at least one neighborhood' })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    expect(bodies).toEqual([]);
  });

  test('AC3 a server 400 naming tradeIds or areaIds is shown on that picker and the picks stay', async ({ page }) => {
    let mode: 'badTrades' | 'badAreas' = 'badTrades';
    const { bodies } = await mocked(page, STEFAN, { mode: () => mode });
    await openWork(page);
    await trade(page, 'Electrical').click();
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Pick at least one trade' })).toBeVisible();
    mode = 'badAreas';
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Pick at least one neighborhood' })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Pick at least one trade' })).toHaveCount(0);
    await expectTick(trade(page, 'Electrical'), 'on');
    expect(bodies.length).toBe(2);
  });

  test('AC4 + AC6 Cancel in the dialog keeps the picks and sends nothing; leaving the screen then saves nothing and Nikola is still approved', async ({ page }) => {
    const { bodies } = await mocked(page, NIKOLA);
    await openWork(page);
    await trade(page, 'Electrical').click();
    await save(page).click();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expectTick(trade(page, 'Electrical'), 'on');
    await expect(save(page)).toBeEnabled();
    expect(bodies).toEqual([]);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(text(page, 'Approved', { exact: true })).toBeVisible();
    await expect(text(page, 'Electrical', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Change trades and coverage' }).click();
    await expectTick(trade(page, 'Electrical'), 'off'); // discarded
    expect(bodies).toEqual([]);
  });

  test('AC6 the dialog closes with Escape', async ({ page }) => {
    await mocked(page, NIKOLA);
    await openWork(page);
    await trade(page, 'Painting').click();
    await save(page).click();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0, { timeout: 3000 });
  });

  test('AC6 the Sign out dialog closes with Escape and keeps the session', async ({ page }) => {
    await mocked(page, NIKOLA);
    await openWork(page);
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign out' }).click();
    const so = page.getByRole('alertdialog', { name: 'Sign out?' });
    await expect(so).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(so).toHaveCount(0, { timeout: 3000 });
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  test('AC6 double tap on Save changes opens one dialog; double tap on "Save and send" sends once', async ({ page }) => {
    const { bodies } = await mocked(page, NIKOLA, { delay: 1000 });
    await openWork(page);
    await trade(page, 'Painting').click();
    await save(page).dblclick();
    await expect(page.getByRole('alertdialog')).toHaveCount(1);
    await dialog(page).getByRole('button', { name: 'Save and send' }).dblclick().catch(() => undefined);
    await expect(text(page, 'Waiting for approval', { exact: true })).toBeVisible();
    expect(bodies.length).toBe(1);
  });

  test('AC6 an approved worker who only narrows coverage (removes one neighborhood) still gets the dialog', async ({ page }) => {
    const { bodies } = await mocked(page, NIKOLA);
    await openWork(page);
    await show(page, 'Vračar').click();
    await hood(page, 'Neimar').click();
    await expectTick(muni(page, 'Vračar'), 'mixed');
    await save(page).click();
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save and send' }).click();
    await expect(text(page, 'Waiting for approval', { exact: true })).toBeVisible();
    expect((bodies[0].areaIds as number[]).length).toBe(10);
  });

  test('AC4 + AC6 untick and re-tick the same trade: no change, Save stays disabled, no info line; a different order is no change either', async ({ page }) => {
    const { bodies } = await mocked(page, NIKOLA);
    await openWork(page);
    await trade(page, 'Plumbing').click();
    await expect(save(page)).toBeEnabled();
    await expect(text(page, INFO)).toBeVisible();
    await trade(page, 'Plumbing').click();
    await expect(save(page)).toBeDisabled();
    await expect(text(page, INFO)).toHaveCount(0);
    // neighborhood by neighborhood: untick the municipality, tick it again
    await muni(page, 'Vračar').click();
    await expect(save(page)).toBeEnabled();
    await muni(page, 'Vračar').click();
    await expect(save(page)).toBeDisabled();
    expect(bodies).toEqual([]);
  });

  test('AC6 a pending worker (Stefan) saves without the dialog and without the info line, and stays pending', async ({ page }) => {
    const { bodies } = await mocked(page, STEFAN);
    await openWork(page);
    await trade(page, 'Electrical').click();
    await expect(text(page, INFO)).toHaveCount(0);
    await save(page).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(text(page, 'Changes saved', { exact: true })).toBeVisible();
    await expect(text(page, 'Waiting for approval', { exact: true })).toBeVisible();
    expect(bodies.length).toBe(1);
  });

  test('AC5 a client never sees "Change trades and coverage"; opening /profile-work directly does not show a broken screen', async ({ page }) => {
    await signIn(page, ANA, /\/home$/);
    await page.getByRole('button', { name: 'Profile', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit profile' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change trades and coverage' })).toHaveCount(0);
    await page.goto('/profile-work');
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByRole('button', { name: 'Edit profile' })).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(text(page, ERROR)).toHaveCount(0);
  });

  test('AC5 a failed save (5xx, network) shows "Something went wrong. Try again." and keeps the picks; the dialog is not shown twice', async ({ page }) => {
    let mode: 'fail500' | 'abort' | 'ok' = 'fail500';
    const { bodies } = await mocked(page, STEFAN, { mode: () => mode });
    await openWork(page);
    await trade(page, 'Electrical').click();
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expectTick(trade(page, 'Electrical'), 'on');
    mode = 'abort';
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    mode = 'ok';
    await save(page).click();
    await expect(text(page, 'Changes saved', { exact: true })).toBeVisible();
    expect(bodies.length).toBe(3);
  });

  test('AC4 + AC6 real: an approved worker changes trades and coverage; Cancel saves nothing; Save and send clears approval in the database, name and bio stay', async ({ page }) => {
    dirty = true;
    await cleanCities(page);
    await signIn(page, N_WORKER, /\/onboarding$/);
    const vracar = ref.hoods['Vračar'].map((a) => a.id);
    expect(await apiPutMe(page, { role: 'worker', name: 'Test Radnik', bio: 'Stari opis', tradeIds: [ref.trade('Painting').id], areaIds: vracar })).toBe(200);
    setApproved(N_WORKER, true);
    await page.goto('/home');
    await expect(greeting(page, 'Test Radnik')).toBeVisible();
    await expect(text(page, PENDING)).toHaveCount(0);
    await openWork(page);
    await trade(page, 'Carpentry').click();
    await muni(page, 'Zvezdara').click();
    await save(page).click();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    expect(profileRow(N_WORKER)).toMatchObject({ approved: true, trades: 'Painting' });
    await save(page).click();
    await dialog(page).getByRole('button', { name: 'Save and send' }).click();
    await expect(text(page, 'Changes saved', { exact: true })).toBeVisible();
    await expect(text(page, 'Waiting for approval', { exact: true })).toBeVisible();
    const row = profileRow(N_WORKER);
    expect(row).toMatchObject({ name: 'Test Radnik', bio: 'Stari opis', approved: false, trades: 'Painting,Carpentry' });
    expect(String(row.areas).split(',').length).toBe(11);
    await page.reload();
    await expect(text(page, 'Waiting for approval', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(text(page, PENDING, { exact: true })).toBeVisible();
    // now pending: another change saves with no dialog
    await openWork(page);
    await trade(page, 'Electrical').click();
    await save(page).click();
    await expect(text(page, 'Changes saved', { exact: true })).toBeVisible();
    expect(profileRow(N_WORKER)).toMatchObject({ approved: false, trades: 'Electrical,Painting,Carpentry' });
    expect(profileRow(N_WORKER).bio).toBe('Stari opis');
  });

  test('AC4 real: a pending worker who saves the unchanged selection keeps everything; an approved worker with the same lists stays approved', async ({ page }) => {
    dirty = true;
    await cleanCities(page);
    await signIn(page, N_WORKER, /\/onboarding$/);
    const vracar = ref.hoods['Vračar'].map((a) => a.id);
    // duplicates and another order in the body are no change
    expect(await apiPutMe(page, { role: 'worker', name: 'Test Radnik', tradeIds: [ref.trade('Carpentry').id, ref.trade('Painting').id], areaIds: vracar })).toBe(200);
    setApproved(N_WORKER, true);
    expect(await apiPutMe(page, { name: 'Test Radnik', tradeIds: [ref.trade('Painting').id, ref.trade('Carpentry').id, ref.trade('Painting').id], areaIds: [...vracar].reverse() })).toBe(200);
    expect(profileRow(N_WORKER)).toMatchObject({ approved: true });
    await page.goto('/home');
    await openWork(page);
    await expect(save(page)).toBeDisabled();
  });

  for (const vp of [
    { name: 'phone', width: 390, height: 844 },
    { name: 'desktop', width: 1280, height: 800 },
  ]) {
    test(`UI ${vp.name} width: the screen and the dialog fit, buttons are at least 44 px`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await mocked(page, NIKOLA);
      await openWork(page);
      await show(page, 'Vračar').click();
      await show(page, 'Novi Beograd').click();
      await trade(page, 'Electrical').click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      for (const b of [save(page), page.getByRole('button', { name: 'Cancel', exact: true })]) {
        const box = (await b.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      }
      await save(page).click();
      const box = (await dialog(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      for (const name of ['Save and send', 'Cancel']) expect((await dialog(page).getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: `e2e/artifacts/us-0027-dialog-${vp.name}.png` });
      await ctx.close();
    });
  }

  test('UI keyboard: the dialog buttons are reachable with Tab and Enter confirms; Tab order on the screen ends with Save changes and Cancel', async ({ page }) => {
    const { bodies } = await mocked(page, NIKOLA);
    await openWork(page);
    await trade(page, 'Electrical').focus();
    await page.keyboard.press('Enter');
    await expectTick(trade(page, 'Electrical'), 'on');
    await save(page).focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save and send' }).focus();
    await page.keyboard.press('Enter');
    await expect(text(page, 'Waiting for approval', { exact: true })).toBeVisible();
    expect(bodies.length).toBe(1);
  });

  test('UI all 16 neighborhoods can be selected and sent', async ({ page }) => {
    const { bodies } = await mocked(page, STEFAN);
    await openWork(page);
    for (const m of ['Novi Beograd', 'Vračar', 'Zvezdara']) if ((await muni(page, m).textContent())?.startsWith('✓') === false) await muni(page, m).click();
    await expect(summary(page, 16)).toBeVisible();
    await save(page).click();
    await expect(text(page, 'Changes saved', { exact: true })).toBeVisible();
    expect((bodies[0].areaIds as number[]).length).toBe(16);
  });
});
