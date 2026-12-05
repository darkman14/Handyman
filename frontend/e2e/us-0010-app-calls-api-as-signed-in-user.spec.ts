import { expect as baseExpect, test, type Page, type Route } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 20_000 });
test.setTimeout(90_000);

const ANA = '+381600000201';
const BLOCKED = 'Your account has been blocked. Contact support.';
const ENDED = 'Your session has ended. Sign in again.';
const ERROR = 'Something went wrong. Try again.';
const CORS = { 'access-control-allow-origin': '*' };

const signInHeading = (page: Page) => page.getByRole('textbox', { name: 'Phone number' });
const tryAgain = (page: Page) => page.getByRole('button', { name: 'Try again' });

async function signIn(page: Page, landOnHome = true) {
  await page.goto(`/code?phone=${encodeURIComponent(ANA)}`);
  await page.getByRole('textbox', { name: 'Code' }).fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  if (landOnHome) await expect(page).toHaveURL(/\/home$/);
}

/** Answers GET /api/me with a fixed problem+json (the CORS preflight still goes to the real API). */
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

/** Counts GET /api/me calls. */
function countMe(page: Page) {
  const n = { value: 0 };
  page.on('request', (r) => {
    if (/\/api\/me$/.test(r.url()) && r.method() === 'GET') n.value++;
  });
  return n;
}

const storedSession = (page: Page) =>
  page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x));
    return k ? (JSON.parse(localStorage.getItem(k)!) as { access_token: string; refresh_token: string; expires_at: number }) : null;
  });

const patchSession = (page: Page, patch: Record<string, unknown>) =>
  page.evaluate((p) => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x))!;
    localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)!), ...p }));
  }, patch);

test.describe('US-0010 app calls the API as the signed-in user', () => {
  test('AC1 home shows a loading state, then Signed in, and the call carries a bearer token', async ({ page }) => {
    let auth: string | undefined;
    await page.route('**/api/me', async (route: Route) => {
      if (route.request().method() === 'GET') {
        auth = route.request().headers()['authorization'];
        await new Promise((r) => setTimeout(r, 1500)); // slow network
      }
      await route.fallback();
    });
    await signIn(page);
    await expect(page.getByRole('progressbar', { name: 'Loading', exact: true })).toBeVisible();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Loading', exact: true })).toHaveCount(0);
    expect(auth).toMatch(/^Bearer ey/);
    expect(auth).toContain((await storedSession(page))!.access_token);
  });

  test('AC1 after sign-in and after reload the home screen is not inert and is reachable by role', async ({ page }) => {
    await signIn(page);
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await expect(page.locator('[inert]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await page.reload();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await expect(page.locator('[inert]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  test('AC1 token never appears in the URL or the browser console', async ({ page }) => {
    const logs: string[] = [];
    page.on('console', (m) => logs.push(m.text()));
    page.on('pageerror', (e) => logs.push(e.message));
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));
    await signIn(page);
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    const s = (await storedSession(page))!;
    for (const secret of [s.access_token, s.refresh_token]) {
      expect(logs.join('\n')).not.toContain(secret);
      expect(urls.join('\n')).not.toContain(secret);
      expect(page.url()).not.toContain(secret);
    }
  });

  test('AC1 reload keeps calling the API as the same user', async ({ page }) => {
    await signIn(page);
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    const n = countMe(page);
    await page.reload();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    expect(n.value).toBeGreaterThanOrEqual(1);
  });

  test('AC2 invalid access token that is not yet expired is replaced by a refreshed one and the call succeeds', async ({ page }) => {
    await signIn(page);
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    const before = (await storedSession(page))!;
    // Looks valid (far-future expiry) but the API rejects it: forces the 401 -> refresh -> retry path.
    await patchSession(page, { access_token: 'x.y.z', expires_at: Math.floor(Date.now() / 1000) + 3600 });
    const statuses: number[] = [];
    const auths: (string | undefined)[] = [];
    page.on('response', (r) => {
      if (/\/api\/me$/.test(r.url()) && r.request().method() === 'GET') {
        statuses.push(r.status());
        auths.push(r.request().headers()['authorization']);
      }
    });
    await page.reload();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    expect(statuses).toEqual([401, 200]);
    expect(auths[0]).toBe('Bearer x.y.z');
    expect(auths[1]).not.toBe(auths[0]);
    await expect(signInHeading(page)).toHaveCount(0);
    expect((await storedSession(page))!.access_token).not.toBe('x.y.z');
    expect((await storedSession(page))!.refresh_token).not.toBe(before.refresh_token); // rotated by the refresh
  });

  test('AC2 expired access token is refreshed silently before the call', async ({ page }) => {
    await signIn(page);
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await patchSession(page, { expires_at: 1 });
    const statuses: number[] = [];
    page.on('response', (r) => {
      if (/\/api\/me$/.test(r.url()) && r.request().method() === 'GET') statuses.push(r.status());
    });
    await page.reload();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    expect(statuses).toEqual([200]);
    expect((await storedSession(page))!.expires_at).toBeGreaterThan(Date.now() / 1000);
  });

  test('AC3 401 after a successful refresh signs out once and the sign-in screen shows the session-ended banner', async ({ page }) => {
    await answerMe(page, 401, 'unauthorized');
    const n = countMe(page);
    const logouts: string[] = [];
    page.on('request', (r) => {
      if (/\/auth\/v1\/logout/.test(r.url()) && r.method() === 'POST') logouts.push(r.url());
    });
    await signIn(page, false);
    await expect(signInHeading(page)).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: ENDED })).toBeVisible();
    expect(await storedSession(page)).toBeNull();
    expect(n.value).toBe(2); // first call, then one retry with the refreshed token, no loop
    expect(logouts.length).toBeLessThanOrEqual(1);
    await page.waitForTimeout(1000);
    expect(n.value).toBe(2);
  });

  test('AC3 banner is gone after the next sign-in and does not come back after a normal sign out', async ({ page }) => {
    await answerMe(page, 401, 'unauthorized');
    await signIn(page, false);
    await expect(page.getByText(ENDED, { exact: true }).first()).toBeVisible();
    await page.unroute('**/api/me');
    await signIn(page);
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
    await expect(signInHeading(page)).toBeVisible();
    await expect(page.getByText(ENDED)).toHaveCount(0);
  });

  test('AC3 401 when the refresh is rejected also signs out with the banner', async ({ page }) => {
    await answerMe(page, 401, 'unauthorized');
    await page.route('**/auth/v1/token?grant_type=refresh_token', (route) =>
      route.request().method() === 'OPTIONS'
        ? route.fallback()
        : route.fulfill({ status: 400, headers: CORS, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid Refresh Token' }) }),
    );
    await signIn(page, false);
    await expect(signInHeading(page)).toBeVisible();
    await expect(page.getByText(ENDED).first()).toBeVisible();
  });

  test('AC3 banner is not a permanent flag: a reload on the sign-in screen no longer shows it', async ({ page }) => {
    await answerMe(page, 401, 'unauthorized');
    await signIn(page, false);
    await expect(page.getByText(ENDED).first()).toBeVisible();
    await page.reload();
    await expect(signInHeading(page)).toBeVisible();
    await expect(page.getByText(ENDED)).toHaveCount(0);
  });

  test('AC4 blocked user sees the full-screen message with only a Sign out action and no contact details', async ({ page }) => {
    await answerMe(page, 403, 'user_blocked');
    await signIn(page, false); // BUG-0043: a blocked user has no stable URL, wait for the message
    await expect(page.getByRole('alert').filter({ hasText: BLOCKED })).toBeVisible();
    const blocked = page.getByText(BLOCKED, { exact: true });
    await expect(blocked).toBeVisible();
    // No contact details or links, and no tel/mailto anywhere.
    await expect(page.getByRole('link')).toHaveCount(0);
    expect(await page.locator('a[href^="tel:"], a[href^="mailto:"]').count()).toBe(0);
    // The blocked card is on top: the button at its position is the blocked screen's own Sign out.
    const topmost = await page.evaluate(() => {
      const t = [...document.querySelectorAll('[role="alert"]')].find((e) => e.textContent?.includes('blocked'))!;
      const r = t.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!hit && (hit === t || t.contains(hit) || hit.contains(t));
    });
    expect(topmost).toBe(true);
  });

  test('AC4 blocked screen stays through URL navigation, reload and the back button', async ({ page }) => {
    await answerMe(page, 403, 'user_blocked');
    await signIn(page, false); // BUG-0043: a blocked user has no stable URL, wait for the message
    await expect(page.getByText(BLOCKED, { exact: true })).toBeVisible();
    for (const url of ['/', `/code?phone=${encodeURIComponent(ANA)}`, '/home']) {
      await page.goto(url);
      await expect(page.getByText(BLOCKED, { exact: true })).toBeVisible();
    }
    await page.goBack().catch(() => undefined);
    await page.waitForTimeout(500);
    expect(await page.getByText('Signed in', { exact: true }).isVisible().catch(() => false)).toBe(false);
    await page.goto('/home');
    await expect(page.getByText(BLOCKED, { exact: true })).toBeVisible();
  });

  test('AC4 blocked user does not make the app loop: GET /api/me is called a bounded number of times (BUG-0031)', async ({ page }) => {
    await answerMe(page, 403, 'user_blocked');
    const n = countMe(page);
    await signIn(page, false); // BUG-0043: a blocked user has no stable URL, wait for the message
    await expect(page.getByText(BLOCKED, { exact: true })).toBeVisible();
    await page.waitForTimeout(3000);
    const settled = n.value;
    expect(settled).toBeGreaterThan(0);
    expect(settled).toBeLessThanOrEqual(4);
    await page.waitForTimeout(2000);
    expect(n.value).toBe(settled); // nothing keeps calling in the background
    await page.goto('/');
    await expect(page.getByText(BLOCKED, { exact: true })).toBeVisible();
    await page.waitForTimeout(2000);
    expect(n.value).toBeLessThanOrEqual(settled + 3); // one fresh load, not a loop
  });

  test('AC4 blocked: Tab and Shift+Tab cannot leave the blocked screen, one button, nothing else in the accessibility tree (BUG-0028)', async ({ page }) => {
    await answerMe(page, 403, 'user_blocked');
    await signIn(page, false); // BUG-0043: a blocked user has no stable URL, wait for the message
    const message = page.getByText(BLOCKED, { exact: true });
    await expect(message).toBeVisible();
    // Focus lands on the blocked message.
    expect(await page.evaluate(() => document.activeElement?.textContent ?? '')).toContain('blocked');
    // Exactly one button and nothing else from the covered home screen.
    await expect(page.getByRole('button')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(page.getByRole('heading')).toHaveCount(0);
    await expect(page.getByText('Welcome')).toHaveCount(0);
    await expect(page.getByText(ERROR)).toHaveCount(0);
    // Focus order only ever visits the Sign out button of the blocked screen (or leaves the page to browser chrome).
    for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Tab']) {
      await page.keyboard.press(key);
      const active = await page.evaluate(() => {
        const a = document.activeElement;
        return a && a !== document.body ? (a.textContent ?? '') : '';
      });
      expect(active === '' || active.includes('Sign out') || active.includes('blocked')).toBe(true);
    }
  });

  test('AC4 Sign out from the blocked screen returns to sign-in without any banner, then a normal user can sign in', async ({ page }) => {
    await answerMe(page, 403, 'user_blocked');
    await signIn(page, false); // BUG-0043: a blocked user has no stable URL, wait for the message
    await expect(page.getByText(BLOCKED, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).last().click();
    await expect(signInHeading(page)).toBeVisible();
    await expect(page.getByText(BLOCKED)).toHaveCount(0);
    await expect(page.getByText(ENDED)).toHaveCount(0);
    expect(await storedSession(page)).toBeNull();
    await page.unroute('**/api/me');
    await signIn(page);
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await expect(page.getByText(BLOCKED)).toHaveCount(0);
  });

  test('AC4 403 with another code (not_allowed) or no body does not show the blocked screen', async ({ page }) => {
    await answerMe(page, 403, 'not_allowed');
    await signIn(page);
    await expect(page.getByText(ERROR)).toBeVisible();
    await expect(page.getByText(BLOCKED)).toHaveCount(0);
    await page.unroute('**/api/me');
    await answerMe(page, 403, undefined, 'forbidden');
    await tryAgain(page).click();
    await expect(page.getByText(ERROR)).toBeVisible();
    await expect(page.getByText(BLOCKED)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(1);
  });

  for (const vp of [{ name: 'phone', width: 390, height: 844 }, { name: 'desktop', width: 1280, height: 800 }]) {
    test(`AC4 blocked screen fits and has a 44px Sign out target at ${vp.name} width`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await answerMe(page, 403, 'user_blocked');
      await signIn(page, false);
      const msg = page.getByText(BLOCKED, { exact: true });
      await expect(msg).toBeVisible();
      const m = (await msg.boundingBox())!;
      expect(m.x).toBeGreaterThanOrEqual(0);
      expect(m.x + m.width).toBeLessThanOrEqual(vp.width);
      const btn = (await page.getByRole('button', { name: 'Sign out' }).last().boundingBox())!;
      expect(btn.height).toBeGreaterThanOrEqual(44);
      expect(btn.x + btn.width).toBeLessThanOrEqual(vp.width);
      await ctx.close();
    });
  }

  for (const status of [500, 502, 503]) {
    test(`AC5 ${status} shows the error message and Try again repeats the call`, async ({ page }) => {
      let fail = true;
      const n = countMe(page);
      await page.route('**/api/me', (route) =>
        route.request().method() === 'OPTIONS'
          ? route.fallback()
          : fail
            ? route.fulfill({ status, headers: CORS, contentType: 'text/html', body: '<h1>boom</h1>' })
            : route.fallback(),
      );
      await signIn(page);
      await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
      await expect(page.getByText('Signed in', { exact: true })).toHaveCount(0);
      expect(n.value).toBe(1);
      fail = false;
      await tryAgain(page).click();
      await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
      await expect(page.getByText(ERROR)).toHaveCount(0);
      expect(n.value).toBe(2);
    });
  }

  test('AC5 network error shows the error message and Try again repeats the call; 5xx never signs out or blocks', async ({ page }) => {
    let fail = true;
    const n = countMe(page);
    await page.route('**/api/me', (route) =>
      route.request().method() === 'OPTIONS' ? route.fallback() : fail ? route.abort('connectionrefused') : route.fallback(),
    );
    await signIn(page);
    await expect(page.getByText(ERROR)).toBeVisible();
    await expect(page.getByText(BLOCKED)).toHaveCount(0);
    await expect(signInHeading(page)).toHaveCount(0);
    await tryAgain(page).click();
    await expect(page.getByText(ERROR)).toBeVisible(); // still down: stays on the error
    expect(n.value).toBe(2);
    fail = false;
    await tryAgain(page).click();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    expect(n.value).toBe(3);
  });

  test('AC5 double click on Try again recovers and does not break the screen', async ({ page }) => {
    let fail = true;
    await page.route('**/api/me', (route) =>
      route.request().method() === 'OPTIONS' ? route.fallback() : fail ? route.fulfill({ status: 500, headers: CORS, body: '' }) : route.fallback(),
    );
    await signIn(page);
    await expect(page.getByText(ERROR)).toBeVisible();
    fail = false;
    await tryAgain(page).dblclick();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
  });

  test('AC5 error screen: Sign out still works and Try again is keyboard operable at phone width', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    let fail = true;
    await page.route('**/api/me', (route) =>
      route.request().method() === 'OPTIONS' ? route.fallback() : fail ? route.fulfill({ status: 500, headers: CORS, body: '' }) : route.fallback(),
    );
    await signIn(page);
    await expect(page.getByText(ERROR)).toBeVisible();
    const btn = (await tryAgain(page).boundingBox())!;
    expect(btn.height).toBeGreaterThanOrEqual(44);
    expect(btn.x + btn.width).toBeLessThanOrEqual(390);
    fail = false;
    await tryAgain(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await ctx.close();
  });

  test('Edge 404 profile_missing goes to onboarding, not the generic error (US-0021)', async ({ page }) => {
    await answerMe(page, 404, 'profile_missing');
    await signIn(page);
    await expect(page.getByText('How will you use Handyman?')).toBeVisible();
    await expect(page.getByText(ERROR)).toHaveCount(0);
    await expect(page.getByText(BLOCKED)).toHaveCount(0);
  });

  test('Edge 200 with a body the app does not read still shows Signed in', async ({ page }) => {
    await page.route('**/api/me', (route) =>
      route.request().method() === 'OPTIONS'
        ? route.fallback()
        : route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001' }) }),
    );
    await signIn(page);
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
  });
});
