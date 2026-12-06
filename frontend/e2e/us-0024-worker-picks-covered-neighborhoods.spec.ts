import { test, type Page } from '@playwright/test';
import {
  CORS,
  ERROR,
  N_WORKER2,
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

// This file owns +381600000303 and deletes its profile after tests that create one (run E03 specs with --workers=1).
const muni = (page: Page, name: string) => page.getByRole('checkbox', { name: `All of ${name}`, exact: true });
const hood = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const show = (page: Page, name: string) => page.getByRole('button', { name: `Show neighborhoods of ${name}`, exact: true });
const hide = (page: Page, name: string) => page.getByRole('button', { name: `Hide neighborhoods of ${name}`, exact: true });
const summary = (page: Page, n: number) => page.getByText(n === 1 ? '1 neighborhood selected' : `${n} neighborhoods selected`, { exact: true });
const create = (page: Page) => page.getByRole('button', { name: 'Create profile' });
const back = (page: Page) => page.getByRole('button', { name: /^Back$/ });
const VRACAR = ['Crveni krst', 'Čubura', 'Englezovac', 'Kalenić', 'Krunski venac', 'Neimar'];
const ZVEZDARA = ['Cvetkova pijaca', 'Đeram', 'Konjarnik', 'Mali Mokri Lug', 'Mirijevo'];

/** Failing or slow GET /api/areas?parentId=<id> for one municipality. */
async function municipalityCall(page: Page, id: number, state: { mode: 'slow' | 'fail' | 'ok' }) {
  await page.route('**/api/areas?parentId=*', async (route) => {
    if (route.request().method() === 'OPTIONS' || !route.request().url().endsWith(`=${id}`)) return route.fallback();
    if (state.mode === 'slow') await new Promise((r) => setTimeout(r, 1500));
    if (state.mode === 'fail') return route.fulfill({ status: 503, headers: CORS, body: '' });
    return route.fallback();
  });
}

async function fillAbout(page: Page, name = 'Nikola Test') {
  await page.getByRole('button', { name: /I fix things/ }).click();
  await page.getByRole('textbox', { name: 'Your name' }).fill(name);
  await page.getByRole('textbox', { name: 'About your work (optional)' }).fill('Opis za proveru');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('checkbox', { name: 'Plumbing', exact: true }).click();
  await page.getByRole('button', { name: 'Next' }).click();
}
async function toAreas(page: Page, { clean = true, name = 'Nikola Test' } = {}) {
  if (clean) await cleanCities(page);
  await signIn(page, N_WORKER2, /\/onboarding$/);
  await fillAbout(page, name);
  await expect(page.getByText('Where do you work?', { exact: true })).toBeVisible();
}

test.describe('US-0024 worker picks covered neighborhoods', () => {
  let ref: Ref;
  let dirty = false;
  test.beforeAll(async ({ request }) => {
    ref = await referenceData(request);
    deleteProfile(N_WORKER2);
  });
  test.afterEach(() => {
    if (dirty) deleteProfile(N_WORKER2);
    dirty = false;
  });

  test('AC1 the coverage step lists the municipalities (single city opened directly); a municipality opens to its neighborhoods in Serbian order', async ({ page }) => {
    await toAreas(page);
    await expect(summary(page, 0)).toBeVisible();
    await expect(muni(page, 'Zvezdara')).toBeVisible();
    const labels = await page.getByRole('checkbox').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    expect(labels).toEqual(['All of Novi Beograd', 'All of Vračar', 'All of Zvezdara']);
    await expect(page.getByRole('button', { name: 'Show Beograd' })).toHaveCount(0); // one city: no city level
    await show(page, 'Vračar').click();
    await expect(hide(page, 'Vračar')).toBeVisible();
    await expect(hood(page, 'Neimar')).toBeVisible();
    const after = await page.getByRole('checkbox').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    expect(after).toEqual(['All of Novi Beograd', 'All of Vračar', ...VRACAR, 'All of Zvezdara']);
    await show(page, 'Zvezdara').click();
    await expect(hood(page, 'Mirijevo')).toBeVisible();
    const z = await page.getByRole('checkbox').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    expect(z.slice(-ZVEZDARA.length)).toEqual(ZVEZDARA);
  });

  test('AC1 more than one city: the picker starts at the city list and still works', async ({ page }) => {
    await page.route('**/api/areas*', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback();
      const q = new URL(route.request().url()).searchParams.get('parentId');
      if (q === null) return route.fulfill({ headers: CORS, json: [{ id: ref.city.id, name: ref.city.name, kind: 'city' }, { id: 9001, name: 'Novi Sad', kind: 'city' }] });
      if (q === '9001') return route.fulfill({ headers: CORS, json: [] });
      return route.fallback();
    });
    await toAreas(page, { clean: false });
    await expect(page.getByRole('button', { name: 'Show Beograd', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show Novi Sad', exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show Novi Sad', exact: true }).click();
    await expect(page.getByText('Nothing to show yet.')).toBeVisible();
    await page.getByRole('button', { name: 'Show Beograd', exact: true }).click();
    await muni(page, 'Vračar').click();
    await expect(summary(page, 6)).toBeVisible();
  });

  test('AC2 tick a municipality: all neighborhoods tick; untick one: partly; tick it again: full; untick the municipality: all clear', async ({ page }) => {
    await toAreas(page);
    await show(page, 'Vračar').click();
    await expect(hood(page, 'Čubura')).toBeVisible();
    await expectTick(muni(page, 'Vračar'), 'off');
    await muni(page, 'Vračar').click();
    for (const n of VRACAR) await expectTick(hood(page, n), 'on');
    await expectTick(muni(page, 'Vračar'), 'on');
    await expect(page.getByText('6 of 6', { exact: true })).toBeVisible();
    await expect(summary(page, 6)).toBeVisible();
    await hood(page, 'Čubura').click();
    await expectTick(hood(page, 'Čubura'), 'off');
    await expectTick(muni(page, 'Vračar'), 'mixed');
    await expect(page.getByText('5 of 6', { exact: true })).toBeVisible();
    await expect(summary(page, 5)).toBeVisible();
    await hood(page, 'Čubura').click();
    await expectTick(muni(page, 'Vračar'), 'on');
    await muni(page, 'Vračar').click();
    for (const n of VRACAR) await expectTick(hood(page, n), 'off');
    await expectTick(muni(page, 'Vračar'), 'off');
    await expect(summary(page, 0)).toBeVisible();
    // from "partly", ticking the municipality completes it (does not clear it)
    await hood(page, 'Neimar').click();
    await expectTick(muni(page, 'Vračar'), 'mixed');
    await muni(page, 'Vračar').click();
    await expectTick(muni(page, 'Vračar'), 'on');
    await expect(summary(page, 6)).toBeVisible();
  });

  test('AC2 ticking neighborhoods one by one ends fully selected; a collapsed municipality keeps its selection and count', async ({ page }) => {
    await toAreas(page);
    await show(page, 'Zvezdara').click();
    for (const n of ZVEZDARA) await hood(page, n).click();
    await expectTick(muni(page, 'Zvezdara'), 'on');
    await expect(page.getByText('5 of 5', { exact: true })).toBeVisible();
    await hide(page, 'Zvezdara').click();
    await expect(hood(page, 'Đeram')).toHaveCount(0);
    await expectTick(muni(page, 'Zvezdara'), 'on');
    await expect(summary(page, 5)).toBeVisible();
    await show(page, 'Zvezdara').click();
    await expectTick(hood(page, 'Đeram'), 'on');
  });

  test('AC2 ticking a collapsed municipality (children not loaded yet) selects all its neighborhoods; all three make 16', async ({ page }) => {
    await toAreas(page);
    await muni(page, 'Vračar').click();
    await expect(summary(page, 6)).toBeVisible();
    await muni(page, 'Novi Beograd').click();
    await muni(page, 'Zvezdara').click();
    await expect(summary(page, 16)).toBeVisible();
    for (const m of ['Novi Beograd', 'Vračar', 'Zvezdara']) await expectTick(muni(page, m), 'on');
    await muni(page, 'Novi Beograd').click();
    await expect(summary(page, 11)).toBeVisible();
    await expectTick(muni(page, 'Novi Beograd'), 'off');
  });

  test('AC2 the tri-state is exposed to assistive technology (aria-checked true, mixed, false)', async ({ page }) => {
    await toAreas(page);
    await show(page, 'Vračar').click();
    await hood(page, 'Čubura').click();
    await expect(muni(page, 'Vračar')).toHaveAttribute('aria-checked', 'mixed');
  });

  test('AC3 whole Vračar plus Đeram saves exactly those seven neighborhoods; GET /api/me and the profile show neighborhoods, never a municipality', async ({ page }) => {
    dirty = true;
    const bodies = await watchPut(page);
    await toAreas(page);
    await muni(page, 'Vračar').click();
    await show(page, 'Zvezdara').click();
    await hood(page, 'Đeram').click();
    await expect(summary(page, 7)).toBeVisible();
    await create(page).click();
    await expect(greeting(page, 'Nikola Test')).toBeVisible();
    expect(bodies.length).toBe(1);
    const sent = (bodies[0] as { areaIds: number[] }).areaIds;
    const expected = [...ref.hoods['Vračar'].map((a) => a.id), ref.hood('Zvezdara', 'Đeram').id];
    expect([...sent].sort((a, b) => a - b)).toEqual(expected.sort((a, b) => a - b));
    expect(sent).not.toContain(ref.munis.find((m) => m.name === 'Vračar')!.id);
    expect(sent).not.toContain(ref.city.id);
    const me = await apiMe(page);
    expect(me.worker!.areas.map((a) => a.name)).toEqual([...VRACAR, 'Đeram']);
    expect(String(profileRow(N_WORKER2).areas).split(',').length).toBe(7);
    await page.getByRole('button', { name: 'Profile' }).click();
    await expect(page.getByText('All of Vračar', { exact: true })).toBeVisible();
    await expect(page.getByText('Đeram', { exact: true })).toBeVisible();
    await expect(page.getByText('All of Zvezdara')).toHaveCount(0); // one of five only
  });

  test('AC4 no neighborhood picked: "Pick at least one neighborhood" is shown and nothing is saved; it clears when one is ticked', async ({ page }) => {
    const bodies = await watchPut(page);
    await toAreas(page);
    await create(page).click();
    const err = page.getByRole('alert').filter({ hasText: 'Pick at least one neighborhood' });
    await expect(err).toBeVisible();
    await muni(page, 'Zvezdara').click();
    await expect(err).toHaveCount(0);
    await muni(page, 'Zvezdara').click();
    await create(page).click();
    await expect(err).toBeVisible();
    expect(bodies).toEqual([]);
    expect(profileRow(N_WORKER2)).toBeUndefined();
  });

  test('AC4 a server 400 naming areaIds shows the generic error and keeps the picks', async ({ page }) => {
    await watchPut(page, (route) =>
      route.fulfill({ status: 400, headers: CORS, contentType: 'application/problem+json', body: JSON.stringify({ status: 400, code: 'validation_failed', errors: { areaIds: ['Unknown area.'] } }) }),
    );
    await toAreas(page);
    await muni(page, 'Vračar').click();
    await create(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(summary(page, 6)).toBeVisible();
    await expect(create(page)).toBeEnabled();
  });

  test('AC5 areas slow: loading state shown', async ({ page }) => {
    await page.route('**/api/areas*', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback();
      if (new URL(route.request().url()).searchParams.has('parentId')) return route.fallback();
      await new Promise((r) => setTimeout(r, 1500));
      const res = await route.fetch();
      const list = (await res.json()) as { kind: string }[];
      return route.fulfill({ response: res, json: list.filter((a) => a.kind.toLowerCase() === 'city') });
    });
    await signIn(page, N_WORKER2, /\/onboarding$/);
    await fillAbout(page);
    await expect(page.getByRole('progressbar', { name: 'Loading areas' })).toBeVisible();
    await expect(muni(page, 'Vračar')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Loading areas' })).toHaveCount(0);
  });

  test('AC5 areas failing: "Something went wrong. Try again." with "Try again"; name, bio and trades are kept', async ({ page }) => {
    let fail = true;
    await page.route('**/api/areas*', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback();
      if (new URL(route.request().url()).searchParams.has('parentId')) return route.fallback();
      if (fail) return route.fulfill({ status: 500, headers: CORS, body: '' });
      const res = await route.fetch();
      const list = (await res.json()) as { kind: string }[];
      return route.fulfill({ response: res, json: list.filter((a) => a.kind.toLowerCase() === 'city') });
    });
    await signIn(page, N_WORKER2, /\/onboarding$/);
    await fillAbout(page);
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(muni(page, 'Vračar')).toBeVisible();
    await back(page).click();
    await expectTick(page.getByRole('checkbox', { name: 'Plumbing', exact: true }), 'on');
    await back(page).click();
    await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue('Nikola Test');
    await expect(page.getByRole('textbox', { name: 'About your work (optional)' })).toHaveValue('Opis za proveru');
  });

  test('AC5 opening a municipality is slow: loading state in that municipality, picks made before are kept', async ({ page }) => {
    const state = { mode: 'slow' as 'slow' | 'fail' | 'ok' };
    await toAreas(page);
    await municipalityCall(page, ref.munis.find((m) => m.name === 'Zvezdara')!.id, state);
    await muni(page, 'Vračar').click();
    await show(page, 'Zvezdara').click();
    await expect(page.getByRole('progressbar', { name: 'Loading areas' })).toBeVisible();
    await expect(hood(page, 'Đeram')).toBeVisible();
    await expect(summary(page, 6)).toBeVisible();
  });

  test('AC5 the call for a municipality fails: error with "Try again" inside it, picks kept, retry loads it', async ({ page }) => {
    const state = { mode: 'fail' as 'slow' | 'fail' | 'ok' };
    await toAreas(page);
    await municipalityCall(page, ref.munis.find((m) => m.name === 'Novi Beograd')!.id, state);
    await muni(page, 'Vračar').click();
    await show(page, 'Novi Beograd').click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(summary(page, 6)).toBeVisible();
    state.mode = 'ok';
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(hood(page, 'Fontana')).toBeVisible();
    await expect(summary(page, 6)).toBeVisible();
  });

  test('AC5 ticking a collapsed municipality while its call fails shows the error and selects nothing until it loads', async ({ page }) => {
    const state = { mode: 'fail' as 'slow' | 'fail' | 'ok' };
    await toAreas(page);
    await municipalityCall(page, ref.munis.find((m) => m.name === 'Zvezdara')!.id, state);
    await muni(page, 'Zvezdara').click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(summary(page, 0)).toBeVisible();
    state.mode = 'ok';
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(summary(page, 5)).toBeVisible();
  });

  test('UI keyboard: Enter on the municipality checkbox ticks it, Tab reaches its expander and the neighborhoods', async ({ page }) => {
    await toAreas(page);
    await muni(page, 'Novi Beograd').focus();
    await page.keyboard.press('Enter');
    await expect(summary(page, 5)).toBeVisible();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Show neighborhoods of Novi Beograd');
    await page.keyboard.press('Enter');
    await expect(hood(page, 'Fontana')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter'); // first neighborhood toggles off
    await expect(summary(page, 4)).toBeVisible();
    await expectTick(muni(page, 'Novi Beograd'), 'mixed');
  });

  for (const vp of [
    { name: 'phone', width: 390, height: 844 },
    { name: 'desktop', width: 1280, height: 800 },
  ]) {
    test(`UI ${vp.name} width: expanded picker fits, long names wrap, targets are at least 44 px`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await page.route('**/api/areas*', async (route) => {
        if (route.request().method() === 'OPTIONS') return route.fallback();
        const q = new URL(route.request().url()).searchParams.get('parentId');
        if (q === null) return route.fulfill({ headers: CORS, json: [{ id: ref.city.id, name: 'Beograd', kind: 'city' }] });
        if (q === String(ref.city.id)) return route.fulfill({ headers: CORS, json: [{ id: 104, name: 'Opština Vračar sa veoma dugačkim imenom za proveru preloma teksta', kind: 'municipality' }] });
        if (q === '104') return route.fulfill({ headers: CORS, json: [{ id: 107, name: 'Naselje sa izuzetno dugačkim nazivom koji mora da se prelomi u više redova', kind: 'neighborhood' }] });
        return route.fallback();
      });
      await toAreas(page, { clean: false });
      await page.getByRole('button', { name: /^Show neighborhoods of/ }).click();
      await expect(page.getByRole('checkbox')).toHaveCount(2);
      for (const c of await page.getByRole('checkbox').all()) {
        const box = (await c.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      }
      const expander = (await page.getByRole('button', { name: /^Hide neighborhoods of/ }).boundingBox())!;
      expect(expander.width).toBeGreaterThanOrEqual(44);
      expect(expander.height).toBeGreaterThanOrEqual(44);
      expect(expander.x + expander.width).toBeLessThanOrEqual(vp.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `e2e/artifacts/us-0024-picker-long-names-${vp.name}.png`, fullPage: true });
      await ctx.close();
    });
  }

  test('UI the real picker at phone width with all municipalities expanded has no horizontal scroll', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await toAreas(page);
    for (const m of ['Novi Beograd', 'Vračar', 'Zvezdara']) await show(page, m).click();
    await expect(hood(page, 'Mali Mokri Lug')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await ctx.close();
  });

  test('UI a double click on Create profile with a full selection sends one request', async ({ page }) => {
    const bodies = await watchPut(page, async (route, body) => {
      await new Promise((r) => setTimeout(r, 1000));
      const me: MeJson = { id: 'x', phone: N_WORKER2, role: 'worker', name: String(body.name), worker: { bio: null, approved: false, trades: [], areas: [] } };
      await fulfillMe(route, me);
    });
    await toAreas(page);
    await muni(page, 'Vračar').click();
    await create(page).dblclick();
    await expect(greeting(page, 'Nikola Test')).toBeVisible();
    expect(bodies.length).toBe(1);
  });
});
