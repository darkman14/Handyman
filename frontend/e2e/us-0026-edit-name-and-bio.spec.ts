import { test, type Page } from '@playwright/test';
import {
  ANA,
  ERROR,
  MARKO,
  N_CLIENT,
  N_WORKER,
  STEFAN,
  apiMe,
  apiPutMe,
  deleteProfile,
  expect,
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

test.setTimeout(120_000);

// Seeded users are only read; saves are answered by a mock that applies the sent name/bio to the real profile, so
// no seeded row changes. Real saves use a client on +381600000301 and a worker on +381600000302 (deleted afterwards).
/** Text that is visible now: earlier screens stay mounted (hidden) in the navigation stack, so the same text can exist twice. */
const text = (page: Page, t: string | RegExp, opts?: { exact?: boolean }) => page.getByText(t, opts).filter({ visible: true });
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Your name' });
const bioField = (page: Page) => page.getByRole('textbox', { name: 'About your work (optional)' });
const save = (page: Page) => page.getByRole('button', { name: 'Save changes' });
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel', exact: true });
const saved = (page: Page) => text(page, 'Changes saved', { exact: true });

/** Signs in, remembers the real profile, and answers PUT /api/me with that profile plus the sent name and bio. */
async function mockedSave(page: Page, phone: string, opts: { fail?: () => 'ok' | 'fail500' | 'abort'; delay?: number } = {}) {
  await signIn(page, phone, /\/home$/);
  const base = await apiMe(page);
  const bodies = await watchPut(page, async (route, body) => {
    const mode = opts.fail?.() ?? 'ok';
    if (opts.delay) await new Promise((r) => setTimeout(r, opts.delay));
    if (mode === 'fail500') return problem(route, 500);
    if (mode === 'abort') return route.abort('connectionrefused');
    const me: MeJson = { ...base, name: String(body.name ?? base.name), worker: base.worker && { ...base.worker, bio: 'bio' in body ? ((body.bio as string) || null) : base.worker.bio } };
    return fulfillMe(route, me);
  });
  return { base, bodies };
}
const openEdit = async (page: Page) => {
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  await page.getByRole('button', { name: 'Edit profile' }).click();
  await expect(nameField(page)).toBeVisible();
};

test.describe('US-0026 edit name and bio', () => {
  let ref: Ref;
  test.beforeAll(async ({ request }) => {
    ref = await referenceData(request);
  });

  test('AC1 a client edits the name: Save is disabled until something changes, Enter saves, "Changes saved" shows, profile and home show the new name without a reload', async ({ page }) => {
    const { bodies } = await mockedSave(page, ANA);
    await openEdit(page);
    await expect(nameField(page)).toHaveValue('Ana Marković');
    await expect(bioField(page)).toHaveCount(0); // clients have no bio
    await expect(save(page)).toBeDisabled();
    await nameField(page).fill('Ana Marković  '); // trailing spaces only: still nothing changed
    await expect(save(page)).toBeDisabled();
    await nameField(page).fill('  Ana Petrović  ');
    await expect(save(page)).toBeEnabled();
    await nameField(page).press('Enter');
    await expect(page).toHaveURL(/\/profile/);
    await expect(saved(page)).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Changes saved' })).toBeVisible(); // announced
    await expect(text(page, 'Ana Petrović', { exact: true })).toBeVisible();
    expect(bodies).toEqual([{ name: 'Ana Petrović' }]); // trimmed; no role, bio, trades or areas
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(greeting(page, 'Ana Petrović')).toBeVisible();
  });

  test('AC1 a real rename of a client round-trips: persisted after reload, name with Serbian letters, hyphen and apostrophe', async ({ page }) => {
    deleteProfile(N_CLIENT);
    try {
      await signIn(page, N_CLIENT, /\/onboarding$/);
      expect(await apiPutMe(page, { role: 'client', name: 'Test Klijent' })).toBe(200);
      await page.goto('/home');
      await openEdit(page);
      await nameField(page).fill('Đorđe Šćepanović-O’Brien');
      await save(page).click();
      await expect(saved(page)).toBeVisible();
      await expect(text(page, 'Đorđe Šćepanović-O’Brien', { exact: true })).toBeVisible();
      await page.goto('/home');
      await expect(greeting(page, 'Đorđe Šćepanović-O’Brien')).toBeVisible();
      expect(profileRow(N_CLIENT)).toMatchObject({ name: 'Đorđe Šćepanović-O’Brien', role: 'Client' });
    } finally {
      deleteProfile(N_CLIENT);
    }
  });

  test('AC2 a worker changes only the bio: the body carries name and bio but never trades or areas; Marko stays Approved, Stefan stays Waiting', async ({ page, browser }) => {
    const { bodies } = await mockedSave(page, MARKO);
    await openEdit(page);
    await expect(bioField(page)).toHaveValue('Development placeholder bio.');
    await expect(text(page, '28 of 500')).toBeVisible();
    await bioField(page).fill('Radim sve vrste instalacija.\nDolazim isti dan.');
    await save(page).click();
    await expect(saved(page)).toBeVisible();
    await expect(text(page, 'Radim sve vrste instalacija.')).toBeVisible();
    await expect(text(page, 'Approved', { exact: true })).toBeVisible();
    expect(bodies).toEqual([{ name: 'Marko Jovanović', bio: 'Radim sve vrste instalacija.\nDolazim isti dan.' }]);
    await expect(text(page, 'All of Novi Beograd', { exact: true })).toBeVisible();
    const ctx = await browser.newContext();
    const p2 = await ctx.newPage();
    const s = await mockedSave(p2, STEFAN);
    await openEdit(p2);
    await bioField(p2).fill('Krečenje i stolarija');
    await save(p2).click();
    await expect(saved(p2)).toBeVisible();
    await expect(text(p2, 'Waiting for approval', { exact: true })).toBeVisible();
    expect(Object.keys(s.bodies[0]).sort()).toEqual(['bio', 'name']);
    await ctx.close();
  });

  test('AC2 a real bio edit by an approved worker keeps approval, trades and coverage in the database', async ({ page }) => {
    deleteProfile(N_WORKER);
    try {
      await signIn(page, N_WORKER, /\/onboarding$/);
      const areaIds = ref.hoods['Vračar'].map((a) => a.id);
      expect(await apiPutMe(page, { role: 'worker', name: 'Test Radnik', tradeIds: [ref.trade('Painting').id, ref.trade('Carpentry').id], areaIds })).toBe(200);
      setApproved(N_WORKER, true);
      await page.goto('/home');
      await openEdit(page);
      await bioField(page).fill('Novi opis posla');
      await nameField(page).fill('Test Radnik Drugi');
      await save(page).click();
      await expect(saved(page)).toBeVisible();
      await expect(text(page, 'Approved', { exact: true })).toBeVisible();
      const row = profileRow(N_WORKER);
      expect(row).toMatchObject({ name: 'Test Radnik Drugi', bio: 'Novi opis posla', approved: true, trades: 'Painting,Carpentry' });
      expect(String(row.areas).split(',').map(Number)).toEqual(areaIds);
    } finally {
      deleteProfile(N_WORKER);
    }
  });

  for (const [label, value] of [
    ['empty', ''],
    ['one character', 'A'],
    ['61 characters', 'z'.repeat(61)],
  ] as const) {
    test(`AC3 name ${label}: "Enter your name" on the field, nothing is sent`, async ({ page }) => {
      const { bodies } = await mockedSave(page, ANA);
      await openEdit(page);
      await nameField(page).fill(value);
      await save(page).click({ force: true });
      await expect(page.getByRole('alert').filter({ hasText: 'Enter your name' })).toBeVisible();
      await expect(nameField(page)).toHaveAttribute('aria-invalid', 'true');
      expect(bodies).toEqual([]);
      await expect(page).toHaveURL(/\/profile-edit$/);
    });
  }

  test('AC3 a bio over 500 characters shows "Keep it under 500 characters" and sends nothing; 500 is fine', async ({ page }) => {
    const { bodies } = await mockedSave(page, MARKO);
    await openEdit(page);
    await bioField(page).fill('š'.repeat(501));
    await expect(text(page, '501 of 500')).toBeVisible();
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Keep it under 500 characters' })).toBeVisible();
    await expect(bioField(page)).toHaveAttribute('aria-invalid', 'true');
    expect(bodies).toEqual([]);
    await bioField(page).fill('š'.repeat(500));
    await save(page).click();
    await expect(saved(page)).toBeVisible();
    expect((bodies[0] as { bio: string }).bio.length).toBe(500);
  });

  test('AC3 a server 400 naming name or bio is shown on that field and the edits are kept (mocked)', async ({ page }) => {
    await signIn(page, MARKO, /\/home$/);
    let field: 'name' | 'bio' = 'name';
    await watchPut(page, (route) => problem(route, 400, 'validation_failed', { [field]: ['Invalid.'] }));
    await openEdit(page);
    await nameField(page).fill('Marko Novi');
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Enter your name' })).toBeVisible();
    await expect(nameField(page)).toHaveValue('Marko Novi');
    field = 'bio';
    await bioField(page).fill('Novi opis');
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Keep it under 500 characters' })).toBeVisible();
    await expect(text(page, ERROR)).toHaveCount(0);
  });

  test('AC3 the real API rejects a name with no letters and the field shows the error; nothing changes', async ({ page }) => {
    await signIn(page, ANA, /\/home$/);
    await openEdit(page);
    await nameField(page).fill('12345');
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Enter your name' })).toBeVisible();
    await expect(page).toHaveURL(/\/profile-edit$/);
    await page.goto('/profile');
    await expect(text(page, 'Ana Marković', { exact: true })).toBeVisible();
  });

  test('AC5 Cancel and the browser Back leave without saving: the profile still shows the old values', async ({ page }) => {
    const { bodies } = await mockedSave(page, MARKO);
    await openEdit(page);
    await nameField(page).fill('Neko Drugi');
    await bioField(page).fill('Nesačuvan opis');
    await cancel(page).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(text(page, 'Marko Jovanović', { exact: true })).toBeVisible();
    await expect(text(page, 'Development placeholder bio.', { exact: true })).toBeVisible();
    await expect(saved(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Edit profile' }).click();
    await expect(nameField(page)).toHaveValue('Marko Jovanović'); // the form starts from the stored values, not the abandoned edit
    await nameField(page).fill('Neko Drugi');
    await page.goBack();
    await expect(text(page, 'Marko Jovanović', { exact: true })).toBeVisible();
    expect(bodies).toEqual([]);
  });

  test('AC5 a failed save (5xx, then network error) shows "Something went wrong. Try again.", keeps the edits, and a retry saves once it works', async ({ page }) => {
    let mode: 'ok' | 'fail500' | 'abort' = 'fail500';
    const { bodies } = await mockedSave(page, MARKO, { fail: () => mode });
    await openEdit(page);
    await nameField(page).fill('Marko Novi');
    await bioField(page).fill('Novi opis');
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(nameField(page)).toHaveValue('Marko Novi');
    await expect(bioField(page)).toHaveValue('Novi opis');
    mode = 'abort';
    await save(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(nameField(page)).toHaveValue('Marko Novi');
    mode = 'ok';
    await save(page).click();
    await expect(saved(page)).toBeVisible();
    expect(bodies.length).toBe(3);
  });

  test('AC5 double click on Save changes sends one request and shows the loading state', async ({ page }) => {
    const { bodies } = await mockedSave(page, ANA, { delay: 1200 });
    await openEdit(page);
    await nameField(page).fill('Ana Nova');
    await save(page).dblclick();
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveAttribute('aria-busy', 'true');
    await expect(saved(page)).toBeVisible();
    expect(bodies.length).toBe(1);
  });

  test('UI direct URL and reload on /profile-edit load the form with the current values; a blocked user gets the blocked screen', async ({ page }) => {
    await signIn(page, MARKO, /\/home$/);
    await page.goto('/profile-edit');
    await expect(nameField(page)).toHaveValue('Marko Jovanović');
    await page.reload();
    await expect(nameField(page)).toHaveValue('Marko Jovanović');
    await expect(bioField(page)).toHaveValue('Development placeholder bio.');
    await page.route('**/api/me', (route) => (route.request().method() === 'GET' ? problem(route, 403, 'user_blocked') : route.fallback()));
    await page.reload();
    await expect(text(page, 'Your account has been blocked. Contact support.', { exact: true })).toBeVisible();
  });

  test('UI loading the profile for the form fails: error with "Try again" and Cancel', async ({ page }) => {
    await signIn(page, MARKO, /\/home$/);
    let fail = true;
    await page.route('**/api/me', (route) => (route.request().method() === 'GET' && fail ? problem(route, 500) : route.fallback()));
    await page.goto('/profile-edit');
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(nameField(page)).toHaveValue('Marko Jovanović');
  });

  test('UI a worker pressing Enter in the name field saves (as the story says Enter submits on web)', async ({ page }) => {
    test.fail(true, 'BUG-0052: Enter in the name field does nothing on the worker edit form');
    const { bodies } = await mockedSave(page, MARKO);
    await openEdit(page);
    await nameField(page).fill('Marko Novi');
    await nameField(page).press('Enter');
    await expect(saved(page)).toBeVisible({ timeout: 5000 });
    expect(bodies.length).toBe(1);
  });

  test('UI "Changes saved" is a one-time confirmation: it is gone after leaving the profile and coming back', async ({ page }) => {
    await mockedSave(page, ANA);
    await openEdit(page);
    await nameField(page).fill('Ana Nova');
    await save(page).click();
    await expect(saved(page)).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Profile', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit profile' })).toBeVisible();
    await expect(saved(page)).toHaveCount(0);
  });

  test('UI "Changes saved" does not come back when the profile page is reloaded', async ({ page }) => {
    test.fail(true, 'BUG-0053: "Changes saved" is kept in the URL (?saved=1), so it shows again after a reload or a shared link');
    await mockedSave(page, ANA);
    await openEdit(page);
    await nameField(page).fill('Ana Nova');
    await save(page).click();
    await expect(saved(page)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Edit profile' })).toBeVisible();
    await expect(saved(page)).toHaveCount(0);
  });

  for (const vp of [
    { name: 'phone', width: 390, height: 844 },
    { name: 'desktop', width: 1280, height: 800 },
  ]) {
    test(`UI ${vp.name} width: the form fits, a 60 character name and a 500 character bio do not overflow`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await mockedSave(page, MARKO);
      await openEdit(page);
      await nameField(page).fill(`${'Ђ'.repeat(30)} ${'Š'.repeat(29)}`);
      await bioField(page).fill(`${'Dugačak '.repeat(60)}`.slice(0, 500));
      for (const b of [save(page), cancel(page)]) {
        const box = (await b.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      }
      expect((await nameField(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await ctx.close();
    });
  }

  test('UI keyboard: Tab from the name field reaches the bio, Save changes and Cancel', async ({ page }) => {
    await mockedSave(page, MARKO);
    await openEdit(page);
    await nameField(page).fill('Marko Novi');
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Tab');
      seen.push(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? ''));
    }
    expect(seen).toEqual(['About your work (optional)', 'Save changes', 'Cancel']);
  });
});
