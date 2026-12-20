import { test, type Page } from '@playwright/test';
import {
  ADMIN,
  ANA,
  CORS,
  ERROR,
  MARKO,
  N_WORKER,
  NIKOLA,
  PENDING,
  STEFAN,
  apiMe,
  apiPutMe,
  deleteProfile,
  expect,
  greeting,
  problem,
  referenceData,
  setApproved,
  signIn,
  type MeJson,
  type Ref,
} from './e03-helpers';

test.setTimeout(120_000);

// Read-only checks use the seeded users and never change them. Tests that change approval use a worker
// created for +381600000302 (deleted afterwards), so no seeded row is touched.
const profileButton = (page: Page) => page.getByRole('button', { name: 'Profile', exact: true });
const openProfile = async (page: Page, phone: string) => {
  await signIn(page, phone, /\/home$/);
  await profileButton(page).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('button', { name: 'Edit profile' })).toBeVisible();
};
const bodyText = (page: Page) => page.locator('body').innerText();

test.describe('US-0025 see my profile', () => {
  let ref: Ref;
  test.beforeAll(async ({ request }) => {
    ref = await referenceData(request);
  });

  test('AC1 Ana opens Profile from home: name, phone in display format and "Client"; no worker sections and no worker buttons', async ({ page }) => {
    await openProfile(page, ANA);
    await expect(page.getByText('Ana Marković', { exact: true })).toBeVisible();
    await expect(page.getByText('+381 60 000 0201', { exact: true })).toBeVisible();
    await expect(page.getByText('Client', { exact: true })).toBeVisible();
    for (const t of ['About your work', 'Trades', 'Where you work', 'Status', 'Waiting for approval', 'Approved']) {
      await expect(page.getByText(t, { exact: true })).toHaveCount(0);
    }
    await expect(page.getByRole('button', { name: 'Edit profile' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change trades and coverage' })).toHaveCount(0);
  });

  test('AC1 sections come in order Name, Phone, Role and the page has a "Profile" heading', async ({ page }) => {
    await openProfile(page, ANA);
    await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
    const text = await bodyText(page);
    const at = ['Name', 'Phone', 'Role'].map((l) => text.indexOf(l));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at.every((i) => i >= 0)).toBe(true);
  });

  test('AC1 while the profile loads there is a loading state (no empty fields), then the data', async ({ page }) => {
    await signIn(page, ANA, /\/home$/);
    await page.route('**/api/me', async (route) => {
      if (route.request().method() === 'GET') await new Promise((r) => setTimeout(r, 1500));
      await route.fallback();
    });
    // a reload opens /profile directly: the profile loads again
    await page.goto('/profile');
    await expect(page.getByRole('progressbar', { name: /Loading/ })).toBeVisible();
    await expect(page.getByText('Ana Marković', { exact: true })).toBeVisible();
    await expect(page.getByRole('progressbar', { name: /Loading/ })).toHaveCount(0);
  });

  test('AC1 direct URL and reload on /profile show the profile; Back goes home; a signed-out visitor is sent to sign-in', async ({ page, browser }) => {
    await signIn(page, ANA, /\/home$/);
    await page.goto('/profile');
    await expect(page.getByText('+381 60 000 0201', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText('+381 60 000 0201', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
    const fresh = await (await browser.newContext()).newPage();
    await fresh.goto('/profile');
    await expect(fresh.getByRole('textbox', { name: 'Phone number' })).toBeVisible();
    await expect(fresh.getByText('Ana Marković')).toHaveCount(0);
  });

  test('AC2 Marko (approved): name, phone, Worker, bio, Electrical then Heating & AC, "All of Novi Beograd" and "All of Zvezdara", Approved', async ({ page }) => {
    await openProfile(page, MARKO);
    await expect(page.getByText('Marko Jovanović', { exact: true })).toBeVisible();
    await expect(page.getByText('+381 60 000 0101', { exact: true })).toBeVisible();
    await expect(page.getByText('Worker', { exact: true })).toBeVisible();
    await expect(page.getByText('Development placeholder bio.', { exact: true })).toBeVisible();
    await expect(page.getByText('All of Novi Beograd', { exact: true })).toBeVisible();
    await expect(page.getByText('All of Zvezdara', { exact: true })).toBeVisible();
    await expect(page.getByText('Vračar')).toHaveCount(0);
    await expect(page.getByText('Approved', { exact: true })).toBeVisible();
    await expect(page.getByText('Waiting for approval')).toHaveCount(0);
    const text = await bodyText(page);
    expect(text.indexOf('Electrical')).toBeGreaterThan(-1);
    expect(text.indexOf('Electrical')).toBeLessThan(text.indexOf('Heating & AC'));
    const order = ['About your work', 'Trades', 'Where you work', 'Status'].map((l) => text.indexOf(l));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    await expect(page.getByRole('button', { name: 'Edit profile' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change trades and coverage' })).toBeVisible();
  });

  test('AC2 Nikola: Serbian letters in the name and neighborhoods are shown; Vračar and Novi Beograd read "All of"', async ({ page }) => {
    await openProfile(page, NIKOLA);
    await expect(page.getByText('Nikola Đorđević', { exact: true })).toBeVisible();
    await expect(page.getByText('All of Vračar', { exact: true })).toBeVisible();
    await expect(page.getByText('All of Novi Beograd', { exact: true })).toBeVisible();
    const text = await bodyText(page);
    expect(text.indexOf('Appliance repair')).toBeLessThan(text.indexOf('Plumbing'));
  });

  test('AC2 a worker covering only some neighborhoods of a municipality sees the municipality and the names, no "All of" line', async ({ page }) => {
    const nb = ref.hoods['Novi Beograd'];
    const me: MeJson = {
      id: 'x', phone: MARKO, role: 'worker', name: 'Marko Jovanović',
      worker: {
        bio: 'Opis',
        approved: true,
        trades: [ref.trade('Electrical')],
        areas: [nb[0], nb[2]].map((a) => ({ id: a.id, name: a.name, parentId: a.parentId!, parentName: 'Novi Beograd' })),
      },
    };
    await signIn(page, MARKO, /\/home$/);
    await page.route('**/api/me', (route) => (route.request().method() === 'GET' ? route.fulfill({ headers: CORS, json: me }) : route.fallback()));
    await page.goto('/profile');
    await expect(page.getByText('Novi Beograd', { exact: true })).toBeVisible();
    await expect(page.getByText(nb[0].name, { exact: true })).toBeVisible();
    await expect(page.getByText(nb[2].name, { exact: true })).toBeVisible();
    await expect(page.getByText(nb[1].name, { exact: true })).toHaveCount(0);
    await expect(page.getByText('All of Novi Beograd')).toHaveCount(0);
  });

  test('AC2 a worker without a bio sees "Not added yet"; a 500 character bio with line breaks stays inside the screen at 390 px', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const long = `${'Dugačak opis bez razmaka '.repeat(10)}\n${'x'.repeat(240)}`.slice(0, 500);
    const mk = (bio: string | null): MeJson => ({
      id: 'x', phone: MARKO, role: 'worker', name: 'Đorđe '.repeat(10).trim().slice(0, 60),
      worker: { bio, approved: true, trades: [ref.trade('Electrical')], areas: [] },
    });
    await signIn(page, MARKO, /\/home$/);
    let bio: string | null = null;
    await page.route('**/api/me', (route) => (route.request().method() === 'GET' ? route.fulfill({ headers: CORS, json: mk(bio) }) : route.fallback()));
    await page.goto('/profile');
    await expect(page.getByText('Not added yet', { exact: true })).toBeVisible();
    bio = long;
    await page.reload();
    await expect(page.getByText(/^Dugačak opis/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await ctx.close();
  });

  test('AC3 Stefan (pending): profile says "Waiting for approval" and home shows the pending message; Marko and Ana never see it', async ({ page, browser }) => {
    await signIn(page, STEFAN, /\/home$/);
    await expect(page.getByText(PENDING, { exact: true })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: PENDING })).toBeVisible(); // an info banner, announced
    await expect(page.getByText(ERROR)).toHaveCount(0);
    await profileButton(page).click();
    await expect(page.getByText('Waiting for approval', { exact: true })).toBeVisible();
    await expect(page.getByText('Approved', { exact: true })).toHaveCount(0);
    for (const phone of [MARKO, ANA]) {
      const ctx = await browser.newContext();
      const p = await ctx.newPage();
      await signIn(p, phone, /\/home$/);
      await expect(p.getByText(/^Hi /)).toBeVisible();
      await expect(p.getByText(PENDING)).toHaveCount(0);
      await ctx.close();
    }
  });

  test('AC3 approval changed directly in the database shows after a reload: pending -> Approved -> pending (own test worker, no seeded row touched)', async ({ page }) => {
    deleteProfile(N_WORKER);
    try {
      await signIn(page, N_WORKER, /\/onboarding$/);
      expect(await apiPutMe(page, { role: 'worker', name: 'Test Radnik', tradeIds: [ref.trade('Painting').id], areaIds: ref.hoods['Vračar'].map((a) => a.id) })).toBe(200);
      await page.goto('/home');
      await expect(page.getByText(PENDING, { exact: true })).toBeVisible();
      setApproved(N_WORKER, true);
      await page.reload();
      await expect(greeting(page, 'Test Radnik')).toBeVisible();
      await expect(page.getByText(PENDING)).toHaveCount(0);
      await profileButton(page).click();
      await expect(page.getByText('Approved', { exact: true })).toBeVisible();
      setApproved(N_WORKER, false);
      await page.reload();
      await expect(page.getByText('Waiting for approval', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(page.getByText(PENDING, { exact: true })).toBeVisible();
    } finally {
      deleteProfile(N_WORKER);
    }
  });

  test('AC4 GET /api/me returns only the caller: a client has id, phone, role, name and worker null; a worker has the worker block', async ({ page, browser }) => {
    await signIn(page, ANA, /\/home$/);
    const ana = await apiMe(page);
    expect(Object.keys(ana).filter((k) => k !== 'status').sort()).toEqual(['homeArea', 'id', 'name', 'phone', 'role', 'worker']); // homeArea added by E04 (US-0058)
    expect(ana).toMatchObject({ status: 200, role: 'client', phone: '+381600000201', name: 'Ana Marković', worker: null });
    const ctx = await browser.newContext();
    const p2 = await ctx.newPage();
    await signIn(p2, MARKO, /\/home$/);
    const marko = await apiMe(p2);
    expect(marko.id).not.toBe(ana.id);
    expect(Object.keys(marko.worker!).sort()).toEqual(['approved', 'areas', 'bio', 'trades']);
    expect(marko.worker!.trades.map((t) => t.name)).toEqual(['Electrical', 'Heating & AC']);
    expect(JSON.stringify(marko)).not.toContain('Ana');
    await ctx.close();
  });

  test('AC4 the Admin sees the generic home and a profile with name, phone and "Admin", no worker sections', async ({ page }) => {
    await openProfile(page, ADMIN);
    await expect(page.getByText('Admin', { exact: true }).nth(1)).toBeVisible();
    await expect(page.getByText('+381 60 000 0999', { exact: true })).toBeVisible();
    await expect(page.getByText('Trades', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Change trades and coverage' })).toHaveCount(0);
  });

  test('AC5 a 5xx and a network error show "Something went wrong. Try again." with "Try again"; the button recovers', async ({ page }) => {
    await signIn(page, ANA, /\/home$/);
    let mode: 'fail500' | 'abort' | 'ok' = 'fail500';
    await page.route('**/api/me', (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      if (mode === 'fail500') return problem(route, 500);
      if (mode === 'abort') return route.abort('connectionrefused');
      return route.fallback();
    });
    await page.goto('/profile');
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(page.getByText('Ana Marković')).toHaveCount(0);
    mode = 'abort';
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    mode = 'ok';
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('+381 60 000 0201', { exact: true })).toBeVisible();
    await expect(page.getByText(ERROR)).toHaveCount(0);
  });

  test('AC5 403 user_blocked shows the blocked screen, 401 sends the user back to sign-in', async ({ page }) => {
    await signIn(page, ANA, /\/home$/);
    await page.route('**/api/me', (route) => (route.request().method() === 'GET' ? problem(route, 403, 'user_blocked') : route.fallback()));
    await page.goto('/profile');
    await expect(page.getByText('Your account has been blocked. Contact support.', { exact: true })).toBeVisible();
    await expect(page.getByText('+381 60 000 0201')).toHaveCount(0);
    await page.unroute('**/api/me');
    await page.route('**/api/me', (route) => (route.request().method() === 'GET' ? problem(route, 401, 'unauthorized') : route.fallback()));
    await page.goto('/profile');
    await expect(page.getByRole('textbox', { name: 'Phone number' })).toBeVisible();
  });

  test('UI sign out from the profile screen works (dialog)', async ({ page }) => {
    await openProfile(page, ANA);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('textbox', { name: 'Phone number' })).toBeVisible();
  });

  for (const vp of [
    { name: 'phone', width: 390, height: 844 },
    { name: 'desktop', width: 1280, height: 800 },
  ]) {
    test(`UI ${vp.name} width: the worker profile fits and buttons are at least 44 px`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await openProfile(page, MARKO);
      await expect(page.getByText('All of Zvezdara', { exact: true })).toBeVisible();
      for (const name of ['Edit profile', 'Change trades and coverage', 'Back', 'Sign out']) {
        const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await ctx.close();
    });
  }

  test('UI keyboard: Tab from the top reaches Edit profile, Change trades and coverage, Back and Sign out in order', async ({ page }) => {
    await openProfile(page, MARKO);
    await expect(page.getByText('All of Zvezdara', { exact: true })).toBeVisible();
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      seen.push(await page.evaluate(() => document.activeElement?.textContent ?? ''));
    }
    expect(seen).toEqual(['Edit profile', 'Change trades and coverage', 'Back', 'Sign out']);
  });
});
