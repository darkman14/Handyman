import { test } from '@playwright/test';
import {
  ERROR,
  N_CLIENT,
  ANA,
  apiMe,
  apiPutMe,
  deleteProfile,
  expect,
  fulfillMe,
  greeting,
  problem,
  profileRow,
  signIn,
  watchPut,
  type MeJson,
} from './e03-helpers';

test.setTimeout(120_000);

// This file owns +381600000301 and deletes its profile after every test (run the E03 specs with --workers=1:
// they share three no-profile numbers and a database).
const clientMe = (name: string): MeJson => ({ id: '00000000-0000-4000-8000-000000000301', phone: N_CLIENT, role: 'client', name, worker: null });

const nameField = (page: import('@playwright/test').Page) => page.getByRole('textbox', { name: 'Your name' });
const createButton = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Create profile' });
const clientCard = (page: import('@playwright/test').Page) => page.getByRole('button', { name: /I need something fixed/ });
const onClientStep = async (page: import('@playwright/test').Page) => {
  await signIn(page, N_CLIENT, /\/onboarding$/);
  await clientCard(page).click();
  await expect(page.getByText('About you', { exact: true })).toBeVisible();
};

test.describe('US-0022 new client creates a profile', () => {
  let dirty = false; // set by tests that create a real profile
  test.beforeAll(() => deleteProfile(N_CLIENT));
  test.afterEach(() => {
    if (dirty) deleteProfile(N_CLIENT);
    dirty = false;
  });

  test('AC1 name only, Enter submits, creates a client profile and the home greets "Hi Ana Marković"', async ({ page }) => {
    dirty = true;
    const bodies = await watchPut(page);
    await onClientStep(page);
    await expect(nameField(page)).toBeFocused(); // autofocus
    await expect(page.getByRole('textbox', { name: /About your work/ })).toHaveCount(0); // no bio for clients
    await nameField(page).fill('Ana Marković');
    await nameField(page).press('Enter');
    await expect(page).toHaveURL(/\/home$/);
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
    await expect(page.getByText('Signed in', { exact: false }).first()).toBeVisible(); // phone line stays (home placeholder)
    await expect(page.getByText("Your profile is waiting for approval", { exact: false })).toHaveCount(0); // client: no pending banner
    expect(bodies).toEqual([{ role: 'client', name: 'Ana Marković' }]); // no phone, id, trades or areas
    expect(profileRow(N_CLIENT)).toMatchObject({ name: 'Ana Marković', role: 'Client', trades: null, areas: null });
  });

  test('AC1 clicking the button works like Enter; name is trimmed before sending', async ({ page }) => {
    dirty = true;
    const bodies = await watchPut(page);
    await onClientStep(page);
    await nameField(page).fill('   Đorđe Šćepanović-O’Brien   ');
    await createButton(page).click();
    await expect(greeting(page, 'Đorđe Šćepanović-O’Brien')).toBeVisible();
    expect(bodies).toEqual([{ role: 'client', name: 'Đorđe Šćepanović-O’Brien' }]);
    expect(profileRow(N_CLIENT)).toMatchObject({ name: 'Đorđe Šćepanović-O’Brien' });
  });

  test('AC2 after saving, reload and signing in again go to home, not onboarding; GET /api/me has role and name', async ({ page }) => {
    dirty = true;
    await signIn(page, N_CLIENT, /\/onboarding$/);
    expect(await apiPutMe(page, { role: 'client', name: 'Ana Marković' })).toBe(200);
    await page.reload();
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
    await expect(page).toHaveURL(/\/home$/);
    expect(await apiMe(page)).toMatchObject({ status: 200, role: 'client', name: 'Ana Marković', phone: N_CLIENT, worker: null });
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('textbox', { name: 'Phone number' })).toBeVisible();
    await signIn(page, N_CLIENT, /\/home$/);
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
    await page.goto('/onboarding');
    await expect(page).toHaveURL(/\/home$/);
  });

  test('AC2 after creating the profile, the browser Back button never shows onboarding again', async ({ page }) => {
    await watchPut(page, (route, body) => fulfillMe(route, clientMe(String(body.name))));
    await onClientStep(page);
    await nameField(page).fill('Ana Marković');
    await createButton(page).click();
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
    for (let i = 0; i < 3; i++) {
      await page.goBack().catch(() => undefined);
      await page.waitForTimeout(500);
      await expect(page.getByText('How will you use Handyman?', { exact: true })).toHaveCount(0);
      await expect(nameField(page)).toHaveCount(0);
    }
  });

  test('AC5 the same user finishing onboarding in two tabs: both succeed, one profile exists and the last save wins (real API)', async ({ page }) => {
    dirty = true;
    await onClientStep(page);
    const second = await page.context().newPage();
    await second.goto('/onboarding');
    await clientCard(second).click();
    await nameField(page).fill('Ana Prva');
    await createButton(page).click();
    await expect(greeting(page, 'Ana Prva')).toBeVisible();
    await nameField(second).fill('Ana Druga');
    await createButton(second).click();
    await expect(greeting(second, 'Ana Druga')).toBeVisible();
    expect(profileRow(N_CLIENT)).toMatchObject({ name: 'Ana Druga', role: 'Client' });
    await page.reload();
    await expect(greeting(page, 'Ana Druga')).toBeVisible();
  });

  test('AC2 a seeded client (Ana) reloads to home with her name', async ({ page }) => {
    await signIn(page, ANA, /\/home$/);
    await page.reload();
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveCount(0);
  });

  for (const [label, value] of [
    ['empty', ''],
    ['only spaces', '    '],
    ['1 character', 'A'],
    ['61 characters', 'a'.repeat(61)],
    ['61 characters after trimming is still too long', ` ${'b'.repeat(61)} `],
  ] as const) {
    test(`AC3 ${label}: "Enter your name" on the field, nothing is saved`, async ({ page }) => {
      const bodies = await watchPut(page);
      await onClientStep(page);
      await nameField(page).fill(value);
      await createButton(page).click();
      const err = page.getByRole('alert').filter({ hasText: 'Enter your name' });
      await expect(err).toBeVisible();
      await expect(nameField(page)).toHaveAttribute('aria-invalid', 'true');
      // announced and tied to the field (aria-describedby points at the alert)
      const describedBy = await nameField(page).getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      expect(await page.locator(`[id="${describedBy}"]`).innerText()).toBe('Enter your name');
      expect(bodies).toEqual([]);
      expect(profileRow(N_CLIENT)).toBeUndefined();
      await expect(page).toHaveURL(/\/onboarding$/);
    });
  }

  test('AC3 the error clears after a valid name is sent; 2 and 60 characters are accepted and sent trimmed', async ({ page }) => {
    const bodies = await watchPut(page, (route, body) => fulfillMe(route, clientMe(String(body.name))));
    await onClientStep(page);
    await nameField(page).fill('A');
    await createButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Enter your name' })).toBeVisible();
    await nameField(page).fill('  Jo  ');
    await createButton(page).click();
    await expect(greeting(page, 'Jo')).toBeVisible();
    expect(bodies).toEqual([{ role: 'client', name: 'Jo' }]);
    // 60 characters
    const sixty = 'M'.repeat(60);
    const page2 = await page.context().newPage();
    await watchPut(page2, (route, body) => fulfillMe(route, clientMe(String(body.name))));
    await page2.goto('/onboarding');
    await clientCard(page2).click();
    await nameField(page2).fill(sixty);
    await createButton(page2).click();
    await expect(greeting(page2, sixty)).toBeVisible();
  });

  test('AC3 a server 400 on name (name the app accepts but the API rejects, e.g. no letters) is shown on the name field', async ({ page }) => {
    dirty = true;
    test.fail(true, 'BUG-0049: a server 400 validation_failed on name shows the generic error instead of "Enter your name" on the field');
    await onClientStep(page);
    await nameField(page).fill('12345'); // two or more characters, passes the app check; the API wants a letter
    await createButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Enter your name' })).toBeVisible();
    await expect(nameField(page)).toHaveAttribute('aria-invalid', 'true');
    expect(profileRow(N_CLIENT)).toBeUndefined();
  });

  test('AC4 a failed save (5xx or network error) shows "Something went wrong. Try again." and keeps the typed name; retry works', async ({ page }) => {
    let mode: 'fail500' | 'abort' | 'ok' = 'fail500';
    const bodies = await watchPut(page, (route, body) =>
      mode === 'fail500'
        ? problem(route, 500, 'server_error')
        : mode === 'abort'
          ? route.abort('connectionrefused')
          : fulfillMe(route, clientMe(String(body.name))),
    );
    await onClientStep(page);
    await nameField(page).fill('Ana Marković');
    await createButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(nameField(page)).toHaveValue('Ana Marković');
    await expect(createButton(page)).toBeEnabled();
    mode = 'abort';
    await createButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(nameField(page)).toHaveValue('Ana Marković');
    mode = 'ok';
    await createButton(page).click();
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
    expect(bodies.length).toBe(3);
  });

  test('AC4 a 400 naming role (mocked) keeps the form and the name, nothing navigates', async ({ page }) => {
    await watchPut(page, (route) => problem(route, 400, 'validation_failed', { role: ['Role is not allowed.'] }));
    await onClientStep(page);
    await nameField(page).fill('Ana Marković');
    await createButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(nameField(page)).toHaveValue('Ana Marković');
    await expect(page).toHaveURL(/\/onboarding$/);
  });

  test('AC5 double click on "Create profile" sends one request, shows the loading state, and lands on home', async ({ page }) => {
    const bodies = await watchPut(page, async (route, body) => {
      await new Promise((r) => setTimeout(r, 1200));
      await fulfillMe(route, clientMe(String(body.name)));
    });
    await onClientStep(page);
    await nameField(page).fill('Ana Marković');
    await createButton(page).dblclick();
    await expect(page.getByRole('button', { name: 'Create profile' })).toHaveAttribute('aria-busy', 'true');
    await expect(nameField(page)).toHaveAttribute('readonly', ''); // not editable while saving
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
    expect(bodies.length).toBe(1);
  });

  test('AC5 Enter pressed twice quickly sends one request', async ({ page }) => {
    const bodies = await watchPut(page, async (route, body) => {
      await new Promise((r) => setTimeout(r, 1000));
      await fulfillMe(route, clientMe(String(body.name)));
    });
    await onClientStep(page);
    await nameField(page).fill('Ana Marković');
    await nameField(page).press('Enter');
    await nameField(page).press('Enter').catch(() => undefined);
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
    expect(bodies.length).toBe(1);
  });

  test('AC5 a really double-clicked real save leaves exactly one profile (real API)', async ({ page }) => {
    dirty = true;
    await onClientStep(page);
    await nameField(page).fill('Ana Marković');
    await createButton(page).dblclick();
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
    expect(profileRow(N_CLIENT)).toMatchObject({ name: 'Ana Marković' });
  });

  test('AC5 a blocked user whose save is answered 403 user_blocked sees the blocked screen, nothing saved', async ({ page }) => {
    await watchPut(page, (route) => problem(route, 403, 'user_blocked'));
    await onClientStep(page);
    await nameField(page).fill('Ana Marković');
    await createButton(page).click();
    await expect(page.getByText('Your account has been blocked. Contact support.', { exact: true })).toBeVisible();
    expect(profileRow(N_CLIENT)).toBeUndefined();
  });

  test('UI Back returns to the role choice and the typed name is kept when coming back; no request on Back', async ({ page }) => {
    const bodies = await watchPut(page);
    await onClientStep(page);
    await nameField(page).fill('Ana Marković');
    await page.getByRole('button', { name: /^Back$/ }).click();
    await expect(page.getByText('How will you use Handyman?', { exact: true })).toBeVisible();
    await clientCard(page).click();
    await expect(nameField(page)).toHaveValue('Ana Marković');
    expect(bodies).toEqual([]);
  });

  test('UI Sign out on the role step and on the name step: Cancel keeps the typed name, confirm signs out and saves nothing', async ({ page }) => {
    const bodies = await watchPut(page);
    await onClientStep(page);
    await nameField(page).fill('Ana Marković');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(nameField(page)).toHaveValue('Ana Marković');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('textbox', { name: 'Phone number' })).toBeVisible();
    expect(bodies).toEqual([]);
    expect(profileRow(N_CLIENT)).toBeUndefined();
  });

  for (const vp of [
    { name: 'phone', width: 390, height: 844 },
    { name: 'desktop', width: 1280, height: 800 },
  ]) {
    test(`UI ${vp.name} width: the form fits, targets are at least 44 px, and a 60-character name wraps on the home screen`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      const long = `${'Đ'.repeat(30)} ${'Š'.repeat(29)}`;
      await watchPut(page, (route, body) => fulfillMe(route, clientMe(String(body.name))));
      await onClientStep(page);
      for (const b of [createButton(page), page.getByRole('button', { name: /^Back$/ }), page.getByRole('button', { name: 'Sign out' })]) {
        const box = (await b.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      }
      const field = (await nameField(page).boundingBox())!;
      expect(field.height).toBeGreaterThanOrEqual(44);
      await nameField(page).fill(long);
      await createButton(page).click();
      await expect(greeting(page, long)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await ctx.close();
    });
  }

  test('UI keyboard only: Tab reaches the name field, Create profile, Back and Sign out in order', async ({ page }) => {
    await onClientStep(page);
    await nameField(page).fill('Ana Marković');
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Tab');
      seen.push(await page.evaluate(() => document.activeElement?.textContent ?? ''));
    }
    expect(seen).toEqual(['Create profile', 'Back', 'Sign out']);
    await page.getByRole('button', { name: 'Create profile' }).focus();
    await page.keyboard.press('Enter');
    await expect(greeting(page, 'Ana Marković')).toBeVisible();
  });
});
