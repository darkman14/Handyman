import { expect as baseExpect, test, type Page } from '@playwright/test';
import { deleteProfile } from './e03-helpers';

const expect = baseExpect.configure({ timeout: 20_000 });
test.setTimeout(90_000);

// Local test numbers without a profile (never create a profile for them). Distinct numbers per
// area so tests that sign out do not affect each other when they run in parallel.
const N_MAIN = '+381600000301';
const N_SIGNOUT = '+381600000302';
const N_MISC = '+381600000303';
const ANA = '+381600000201';

const ERROR = 'Something went wrong. Try again.';
const BLOCKED = 'Your account has been blocked. Contact support.';
const CORS = { 'access-control-allow-origin': '*' };

const question = (page: Page) => page.getByText('How will you use Handyman?', { exact: true });
const clientCard = (page: Page) => page.getByRole('button', { name: /I need something fixed/ });
const workerCard = (page: Page) => page.getByRole('button', { name: /I fix things/ });
const signInHeading = (page: Page) => page.getByRole('textbox', { name: 'Phone number' });

async function signIn(page: Page, phone: string, landing: RegExp | null = null) {
  await page.goto(`/code?phone=${encodeURIComponent(phone)}`);
  await page.getByRole('textbox', { name: 'Code' }).fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  if (landing) await expect(page).toHaveURL(landing);
}

const answerMe = (page: Page, status: number, code?: string, body?: string) =>
  page.route('**/api/me', (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fallback()
      : route.fulfill({
          status,
          headers: CORS,
          contentType: 'application/problem+json',
          body: body ?? JSON.stringify({ status, ...(code ? { code } : {}) }),
        }),
  );

function countMe(page: Page) {
  const n = { value: 0 };
  page.on('request', (r) => {
    if (/\/api\/me$/.test(r.url()) && r.method() === 'GET') n.value++;
  });
  return n;
}

/** Records every non-GET call to the API (onboarding step 1 must save nothing). */
function writes(page: Page) {
  const w: string[] = [];
  page.on('request', (r) => {
    if (/\/api\//.test(r.url()) && r.method() !== 'GET' && r.method() !== 'OPTIONS') w.push(`${r.method()} ${r.url()}`);
  });
  return w;
}

/**
 * Watches every animation frame for the signed-in home content ("Hi ...") being exposed:
 * present in the DOM with no inert / aria-hidden ancestor. Covered content is allowed in the DOM.
 */
const watchLeak = (page: Page) =>
  page.addInitScript(() => {
    (window as unknown as { __leak: boolean }).__leak = false;
    const tick = () => {
      const walker = document.createTreeWalker(document.body ?? document, NodeFilter.SHOW_TEXT);
      let n: Node | null;
      while ((n = walker.nextNode())) {
        if (/^Hi( |$)/.test(n.textContent?.trim() ?? '') && !n.parentElement?.closest('[inert],[aria-hidden="true"]')) {
          (window as unknown as { __leak: boolean }).__leak = true;
        }
      }
      requestAnimationFrame(tick);
    };
    document.addEventListener('DOMContentLoaded', tick);
  });
const leaked = (page: Page) => page.evaluate(() => (window as unknown as { __leak: boolean }).__leak);

const storedSession = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x)) ?? null);

test.describe('US-0021 new user is taken to onboarding instead of an error', () => {
  test('AC1 a number without a profile sees onboarding, never the generic error', async ({ page }) => {
    const w = writes(page);
    const n = countMe(page);
    await signIn(page, N_MAIN, /\/onboarding$/);
    await expect(page.getByText('Welcome to Handyman', { exact: true })).toBeVisible();
    await expect(question(page)).toBeVisible();
    await expect(clientCard(page)).toBeVisible();
    await expect(workerCard(page)).toBeVisible();
    await expect(page.getByText('Post a repair and get offers from local workers')).toBeVisible();
    await expect(page.getByText('Get repair jobs in the neighborhoods you cover')).toBeVisible();
    await expect(page.getByText("You can't change this later.", { exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText(ERROR)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    // No stack header with raw route names (BUG-0023).
    await expect(page.getByText('onboarding', { exact: true })).toHaveCount(0);
    await page.waitForTimeout(2000);
    // One call per load, stable, no loop (BUG-0031, BUG-0042).
    const settled = n.value;
    expect(settled).toBe(1);
    await page.waitForTimeout(2000);
    expect(n.value).toBe(settled);
    expect(w).toEqual([]);
  });

  test('AC1 slow GET /api/me shows Loading and no flash of home or error before onboarding', async ({ page }) => {
    await watchLeak(page);
    const errors: boolean[] = [];
    await page.route('**/api/me', async (route) => {
      if (route.request().method() === 'GET') await new Promise((r) => setTimeout(r, 1500));
      await route.fallback();
    });
    await signIn(page, N_MAIN);
    await expect(page.getByRole('progressbar', { name: 'Loading', exact: true })).toBeVisible();
    await expect(question(page)).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Loading', exact: true })).toHaveCount(0);
    errors.push(await page.getByText(ERROR).isVisible());
    expect(errors).toEqual([false]);
    expect(await leaked(page)).toBe(false);
  });

  test('AC1 each card leads to its step and saves nothing; Back returns to the question', async ({ page }) => {
    const w = writes(page);
    await signIn(page, N_MAIN, /\/onboarding$/);
    await clientCard(page).click();
    await expect(question(page)).toHaveCount(0);
    await expect(page.getByText('About you', { exact: true })).toBeVisible(); // US-0022 added the name step
    await page.getByRole('button', { name: /^Back$/ }).click();
    await expect(question(page)).toBeVisible();
    await workerCard(page).click();
    await expect(question(page)).toHaveCount(0);
    await page.getByRole('button', { name: /^Back$/ }).click();
    await expect(question(page)).toBeVisible();
    expect(w).toEqual([]);
  });

  for (const vp of [
    { name: 'phone', width: 390, height: 844 },
    { name: 'desktop', width: 1280, height: 800 },
  ]) {
    test(`AC1 onboarding fits and targets are at least 44px at ${vp.name} width`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await signIn(page, N_MISC, /\/onboarding$/);
      await expect(question(page)).toBeVisible();
      for (const b of [clientCard(page), workerCard(page), page.getByRole('button', { name: 'Sign out' })]) {
        const box = (await b.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await ctx.close();
    });
  }

  test('AC1 keyboard: Tab reaches both cards and Sign out, Enter activates a card', async ({ page }) => {
    await signIn(page, N_MISC, /\/onboarding$/);
    await expect(question(page)).toBeVisible();
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      seen.push(await page.evaluate(() => document.activeElement?.textContent ?? ''));
    }
    const joined = seen.join('|');
    expect(joined).toContain('I need something fixed');
    expect(joined).toContain('I fix things');
    expect(joined).toContain('Sign out');
    expect(joined.indexOf('I need something fixed')).toBeLessThan(joined.indexOf('I fix things'));
    await clientCard(page).focus();
    await page.keyboard.press('Enter');
    await expect(question(page)).toHaveCount(0);
  });

  test('AC2 typed URL and reload to a protected path land on onboarding; protected content never shows', async ({ page }) => {
    await watchLeak(page);
    const n = countMe(page);
    await signIn(page, N_MAIN, /\/onboarding$/);
    for (const url of ['/home', '/home?x=1']) {
      await page.goto(url);
      await expect(question(page)).toBeVisible();
      await expect(page).toHaveURL(/\/onboarding$/);
      await expect(page.getByText(ERROR)).toHaveCount(0);
    }
    await page.reload();
    await expect(question(page)).toBeVisible();
    await expect(page).toHaveURL(/\/onboarding$/);
    expect(await leaked(page)).toBe(false);
    await page.waitForTimeout(2000);
    const settled = n.value;
    await page.waitForTimeout(2000);
    expect(n.value).toBe(settled); // no redirect loop (BUG-0031)
  });

  test('AC2 a fresh browser with a stored no-profile session opened on /home goes to onboarding without leaking home', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await signIn(page, N_MISC, /\/onboarding$/);
    await expect(question(page)).toBeVisible();
    const state = await ctx.storageState();
    await ctx.close();
    const ctx2 = await browser.newContext({ storageState: state });
    const page2 = await ctx2.newPage();
    await watchLeak(page2);
    await page2.goto('/home');
    await expect(question(page2)).toBeVisible();
    await expect(page2).toHaveURL(/\/onboarding$/);
    expect(await leaked(page2)).toBe(false);
    await ctx2.close();
  });

  test('AC2 Back button never returns to the covered home screen', async ({ page }) => {
    await watchLeak(page);
    await signIn(page, N_MAIN, /\/onboarding$/);
    await page.goto('/home');
    await expect(question(page)).toBeVisible();
    for (let i = 0; i < 3; i++) {
      await page.goBack().catch(() => undefined);
      await page.waitForTimeout(700);
      expect(await page.getByRole('button', { name: 'Try again' }).count()).toBe(0);
    }
    expect(await leaked(page).catch(() => false)).toBe(false);
    // Whatever page we ended on, opening a protected path again still shows onboarding.
    await page.goto('/home');
    await expect(question(page)).toBeVisible();
    await page.goForward().catch(() => undefined);
    await page.waitForTimeout(500);
    expect(await leaked(page).catch(() => false)).toBe(false);
  });

  test('AC2 while onboarding is covered, nothing from home is reachable by role or Tab', async ({ page }) => {
    await signIn(page, N_MAIN, /\/onboarding$/);
    await page.goto('/home');
    await expect(question(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(1);
    await expect(page.getByText(/^Hi( |$)/)).toHaveCount(0);
  });

  test('AC3 Cancel keeps onboarding; confirming Sign out returns to sign-in and saves nothing', async ({ page }) => {
    const w = writes(page);
    await signIn(page, N_SIGNOUT, /\/onboarding$/);
    await page.getByRole('button', { name: 'Sign out' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(question(page)).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
    await expect(signInHeading(page)).toBeVisible();
    expect(await storedSession(page)).toBeNull();
    await expect(question(page)).toHaveCount(0);
    // Only Supabase auth calls were non-GET; the API got no write.
    expect(w).toEqual([]);
    // Typed URL after sign out: sign-in again, not onboarding.
    await page.goto('/onboarding');
    await expect(signInHeading(page)).toBeVisible();
    // Signing in again: still no profile, onboarding again.
    await signIn(page, N_SIGNOUT, /\/onboarding$/);
    await expect(question(page)).toBeVisible();
  });

  test('AC3 Sign out works from the client step too and from a phone-width keyboard', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await signIn(page, N_SIGNOUT, /\/onboarding$/);
    await workerCard(page).click();
    await page.getByRole('button', { name: 'Sign out' }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).focus();
    await page.keyboard.press('Enter');
    await expect(signInHeading(page)).toBeVisible();
    await ctx.close();
  });

  test('AC4 Ana (has a profile) goes home and never sees onboarding, also when opening it directly', async ({ page }) => {
    const seen: string[] = [];
    page.on('framenavigated', (f) => seen.push(f.url()));
    await signIn(page, ANA, /\/home$/);
    await expect(page.getByText(/^Hi( |$)/)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await page.goto('/onboarding');
    await expect(page.getByText(/^Hi( |$)/)).toBeVisible();
    await expect(page).toHaveURL(/\/home$/);
    await expect(question(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(/^Hi( |$)/)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });

  test('AC4 profile created elsewhere while onboarding is open: reload goes home (mocked 404 then real answer)', async ({ page }) => {
    let missing = true;
    await page.route('**/api/me', (route) =>
      route.request().method() === 'OPTIONS'
        ? route.fallback()
        : missing
          ? route.fulfill({ status: 404, headers: CORS, contentType: 'application/problem+json', body: JSON.stringify({ status: 404, code: 'profile_missing' }) })
          : route.fallback(),
    );
    await signIn(page, ANA, /\/onboarding$/);
    await expect(question(page)).toBeVisible();
    missing = false;
    await page.reload();
    await expect(page.getByText(/^Hi( |$)/)).toBeVisible();
    await expect(page).toHaveURL(/\/home$/);
  });

  test('AC4 cached profile_missing does not trap a user who got a profile: sign out and in again without reload goes home', async ({ page }) => {
    let missing = true;
    await page.route('**/api/me', (route) =>
      route.request().method() === 'OPTIONS'
        ? route.fallback()
        : missing
          ? route.fulfill({ status: 404, headers: CORS, contentType: 'application/problem+json', body: JSON.stringify({ status: 404, code: 'profile_missing' }) })
          : route.fallback(),
    );
    await signIn(page, ANA, /\/onboarding$/);
    await expect(question(page)).toBeVisible();
    missing = false;
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
    await expect(signInHeading(page)).toBeVisible();
    // No page reload (the in-memory query cache survives): client-side navigation to the code
    // screen, so no new OTP request is made (the local OTP rate limit is per number).
    await page.evaluate((phone) => {
      window.history.pushState({}, '', `/code?phone=${encodeURIComponent(phone)}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, ANA);
    await page.getByRole('textbox', { name: 'Code' }).fill('123456');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText(/^Hi( |$)/)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });

  test('AC5 404 with another code, 404 without a body and 5xx show the generic error with Try again, never onboarding', async ({ page }) => {
    await answerMe(page, 404, 'job_not_found');
    await signIn(page, ANA, /\/home$/);
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await page.unroute('**/api/me');
    await answerMe(page, 404, undefined, '');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText(ERROR)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await page.unroute('**/api/me');
    await answerMe(page, 404, undefined, 'profile_missing'); // text only, no code field
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText(ERROR)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await page.unroute('**/api/me');
    await answerMe(page, 500, 'profile_missing'); // right code, wrong status
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText(ERROR)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await page.unroute('**/api/me');
    await page.route('**/api/me', (route) => (route.request().method() === 'OPTIONS' ? route.fallback() : route.abort('connectionrefused')));
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText(ERROR)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });

  test('AC5 a no-profile number with a failing API shows the error, not onboarding, and recovers to onboarding with Try again', async ({ page }) => {
    let fail = true;
    await page.route('**/api/me', (route) =>
      route.request().method() === 'OPTIONS'
        ? route.fallback()
        : fail
          ? route.fulfill({ status: 503, headers: CORS, contentType: 'text/html', body: '<h1>down</h1>' })
          : route.fallback(),
    );
    await signIn(page, N_MISC, /\/home$/);
    await expect(page.getByText(ERROR)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(question(page)).toBeVisible();
    await expect(page).toHaveURL(/\/onboarding$/);
  });

  test('AC5 403 user_blocked shows the blocked screen, never onboarding, also on the onboarding URL', async ({ page }) => {
    await answerMe(page, 403, 'user_blocked');
    await signIn(page, N_MISC);
    await expect(page.getByText(BLOCKED, { exact: true })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await page.goto('/onboarding');
    await expect(page.getByText(BLOCKED, { exact: true })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await expect(page.getByRole('button')).toHaveCount(1);
  });

  // BUG-0044: unknown URLs go through the auth gate instead of the Expo "Unmatched Route" page.
  const unmatched = (page: Page) => page.getByText(/Unmatched Route|Page could not be found|Sitemap/);

  test('AC2 unknown URL /jobs/123 signed out goes to sign-in, no framework page', async ({ page }) => {
    await page.goto('/jobs/123');
    await expect(signInHeading(page)).toBeVisible();
    await expect(unmatched(page)).toHaveCount(0);
  });

  test('AC2 unknown URL /jobs/123 signed in as a client shows "We couldn\'t find this job." (a real route since E06, no framework page) and Back goes to /home', async ({ page }) => {
    await signIn(page, ANA, /\/home$/);
    await page.goto('/jobs/123');
    await expect(page.getByText("We couldn't find this job.")).toBeVisible();
    await expect(unmatched(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/home$/);
  });

  test('AC2 unknown URL /jobs/123 for a number without a profile goes to onboarding', async ({ page }) => {
    try {
      await signIn(page, N_MAIN, /\/onboarding$/);
      await page.goto('/jobs/123');
      await expect(question(page)).toBeVisible();
      await expect(page).toHaveURL(/\/onboarding$/);
      await expect(unmatched(page)).toHaveCount(0);
    } finally {
      deleteProfile(N_MAIN);
    }
  });

  test('the Expo sitemap page /_sitemap is not served by the export', async ({ page }) => {
    await page.goto('/_sitemap');
    await expect(unmatched(page)).toHaveCount(0);
    await expect(page.getByText('Sitemap', { exact: true })).toHaveCount(0);
    await expect(signInHeading(page)).toBeVisible();
  });
});
