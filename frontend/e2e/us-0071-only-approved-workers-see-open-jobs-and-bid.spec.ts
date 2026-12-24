import { test } from '@playwright/test';
import { ADMIN, API, N_CLIENT, PENDING, signIn } from './e03-helpers';
import { api } from './e04-helpers';
import { ANA, CUBURA, MARKO, STEFAN, TITLE, bidCount, cleanup5, expect, home, insertBid5, insertJob5, sectionHeading, setBlocked, sql } from './e05-helpers';

test.setTimeout(150_000);

const T = `${TITLE} 0071`;
const bid = () => {
  const s = new Date(Date.now() + 86_400_000);
  return { arrivalWindowStart: s.toISOString(), arrivalWindowEnd: new Date(s.getTime() + 2 * 3_600_000).toISOString(), diagnosticFee: 100, hourlyRate: 200, note: null };
};
const setApproved = (phone: string, at: string | null) =>
  sql(`update app.worker_profiles set approved_at = ${at ? `'${at}'` : 'null'} where user_id = (select id from app.users where phone = '${phone}') returning user_id`);

let painting: { id: string };
let electrical: { id: string };
let markoApproved: string;

test.describe('US-0071 only approved workers see open jobs and bid', () => {
  test.beforeAll(() => {
    cleanup5();
    painting = insertJob5({ title: `${T} painting`, trade: 'Painting', areaId: CUBURA });
    electrical = insertJob5({ title: `${T} electrical` });
    markoApproved = String(sql(`select approved_at from app.worker_profiles where user_id = (select id from app.users where phone = '${MARKO}')`)[0].approved_at);
    insertBid5(painting.id, MARKO); // Marko has something to withdraw while pending (not a match for him, the bid is data only)
  });
  test.afterAll(() => {
    setApproved(MARKO, markoApproved);
    setBlocked(MARKO, false);
    cleanup5();
  });

  test('AC1 a pending worker sees only the banner and My bids, no Open jobs; the API answers 403 worker_not_approved and creates nothing', async ({ page }) => {
    await home(page, STEFAN);
    await expect(page.getByText(PENDING).filter({ visible: true })).toBeVisible();
    await expect(sectionHeading(page, 'Open jobs')).toHaveCount(0);
    await expect(sectionHeading(page, 'My bids')).toBeVisible();
    await expect(page.getByText('Something went wrong. Try again.')).toHaveCount(0);
    const list = await api(page, 'GET', '/api/jobs/open');
    expect(list.status).toBe(403);
    expect(list.body.code).toBe('worker_not_approved');
    const post = await api(page, 'POST', `/api/jobs/${painting.id}/bids`, bid());
    expect(post.status).toBe(403);
    expect(post.body.code).toBe('worker_not_approved');
    expect(bidCount(painting.id)).toBe(1); // only the fixture bid of Marko
    // the bid form is not reachable by typing the route
    await page.goto(`/jobs/${painting.id}/bid`);
    await expect(page).toHaveURL(/\/home$/);
    expect(API).toBeTruthy();
  });

  test('AC2 an approved worker sent back to pending sees the banner after refresh; approved again the list works', async ({ page }) => {
    await home(page, MARKO);
    await expect(sectionHeading(page, 'Open jobs')).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`^Open job #\\d+ ${T} electrical`) }).filter({ visible: true }).filter({ hasText: ' · ' })).toBeVisible();
    setApproved(MARKO, null);
    // approval cleared while the app is open: Refresh reloads the profile and the home shows the banner
    await page.getByRole('button', { name: 'Refresh', exact: true }).filter({ visible: true }).click();
    await expect(page.getByText(PENDING).filter({ visible: true })).toBeVisible();
    await expect(sectionHeading(page, 'Open jobs')).toHaveCount(0);
    const list = await api(page, 'GET', '/api/jobs/open');
    expect(list.body.code).toBe('worker_not_approved');
    const post = await api(page, 'POST', `/api/jobs/${electrical.id}/bids`, bid());
    expect(post.body.code).toBe('worker_not_approved');
    // check order: an invalid body is still 403, not 400
    const bad = await api(page, 'POST', `/api/jobs/${electrical.id}/bids`, { diagnosticFee: -1 });
    expect(bad.status).toBe(403);
    setApproved(MARKO, markoApproved);
    await page.getByRole('button', { name: 'Refresh', exact: true }).filter({ visible: true }).click();
    await expect(sectionHeading(page, 'Open jobs')).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`^Open job #\\d+ ${T} electrical`) }).filter({ visible: true }).filter({ hasText: ' · ' })).toBeVisible();
  });

  test('AC3 clients and the admin get 403 not_allowed; their homes have no Open jobs or My bids; the bid route goes back home', async ({ page, browser }) => {
    await home(page, ANA);
    await expect(sectionHeading(page, 'Open jobs')).toHaveCount(0);
    await expect(sectionHeading(page, 'My bids')).toHaveCount(0);
    await expect(sectionHeading(page, 'My requests')).toBeVisible();
    for (const [m, p, b] of [['GET', '/api/jobs/open'], ['POST', `/api/jobs/${electrical.id}/bids`, bid()], ['GET', '/api/bids/mine'], ['DELETE', `/api/bids/${electrical.id}`]] as const) {
      const r = await api(page, m, p, b);
      expect(r.status, `${m} ${p}`).toBe(403);
      expect(r.body.code).toBe('not_allowed');
    }
    await page.goto(`/jobs/${electrical.id}/bid`);
    await expect(page).toHaveURL(/\/home$/);
    await expect(sectionHeading(page, 'My requests')).toBeVisible();
    await expect(page.getByText(/Page not found|Unmatched Route/i)).toHaveCount(0);
    // the admin: home unchanged (no worker or client sections), API 403
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await home(admin, ADMIN);
    await expect(sectionHeading(admin, 'Open jobs')).toHaveCount(0);
    await expect(sectionHeading(admin, 'My bids')).toHaveCount(0);
    await expect(sectionHeading(admin, 'My requests')).toHaveCount(0);
    for (const [m, p, b] of [['GET', '/api/jobs/open'], ['POST', `/api/jobs/${electrical.id}/bids`, bid()], ['GET', '/api/bids/mine'], ['DELETE', `/api/bids/${electrical.id}`]] as const) {
      const r = await api(admin, m, p, b);
      expect(r.status, `admin ${m} ${p}`).toBe(403);
      expect(r.body.code).toBe('not_allowed');
    }
    await admin.goto(`/jobs/${electrical.id}/bid`);
    await expect(admin).toHaveURL(/\/home$/);
    await ctx.close();
    expect(bidCount(electrical.id)).toBe(0);
  });

  test('AC4 no profile: 404 profile_missing and onboarding; blocked worker: user_blocked and the blocked screen', async ({ page, browser }) => {
    await signIn(page, N_CLIENT, /\/onboarding$/);
    for (const [m, p, b] of [['GET', '/api/jobs/open'], ['POST', `/api/jobs/${electrical.id}/bids`, bid()], ['GET', '/api/bids/mine'], ['DELETE', `/api/bids/${electrical.id}`]] as const) {
      const r = await api(page, m, p, b);
      expect(r.status, `${m} ${p}`).toBe(404);
      expect(r.body.code).toBe('profile_missing');
    }
    await page.goto('/home');
    await expect(page).toHaveURL(/\/onboarding$/);

    const ctx = await browser.newContext();
    page = await ctx.newPage();
    await home(page, MARKO);
    setBlocked(MARKO, true);
    try {
      for (const [m, p] of [['GET', '/api/jobs/open'], ['GET', '/api/bids/mine']] as const) {
        const r = await api(page, m, p);
        expect(r.status).toBe(403);
        expect(r.body.code).toBe('user_blocked');
      }
      await page.reload();
      await expect(page.getByText('Your account has been blocked. Contact support.').filter({ visible: true })).toBeVisible();
      await expect(sectionHeading(page, 'Open jobs')).toHaveCount(0);
    } finally {
      setBlocked(MARKO, false);
      await ctx.close();
    }
  });

  test('AC5 no token or a garbled token is 401 unauthorized on all four endpoints', async ({ request }) => {
    for (const headers of [{}, { authorization: 'Bearer garbage' }, { authorization: 'Bearer ' }] as Record<string, string>[]) {
      for (const [m, p] of [['get', '/api/jobs/open'], ['post', `/api/jobs/${electrical.id}/bids`], ['get', '/api/bids/mine'], ['delete', `/api/bids/${electrical.id}`]] as const) {
        const r = await request[m](`${API}${p}`, { headers, ...(m === 'post' ? { data: bid() } : {}) });
        expect(r.status(), `${m} ${p} ${JSON.stringify(headers)}`).toBe(401);
        expect((await r.json()).code).toBe('unauthorized');
      }
    }
  });
});
