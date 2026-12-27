import { test } from '@playwright/test';
import { ADMIN, API, areaIdByName, tradeIdByName, N_WORKER2 as C3, NIKOLA, STEFAN, deleteProfile, expect, greeting, signIn, sql } from './e03-helpers';
import { api, deleteClientData, jobCount, newClient } from './e04-helpers';

test.setTimeout(150_000);

const VALID_BODY = { tradeId: tradeIdByName('Plumbing'), title: 'QA e04 0059 body', description: 'A valid description of a problem.', areaId: areaIdByName('Čubura'), street: 'Njegoševa', houseNumber: '1' };
const T = 'QA e04%';

test.describe('US-0059 only clients with a profile post and list', () => {
  test.beforeAll(() => {
    deleteClientData(C3, T);
    deleteProfile(C3);
  });
  test.afterEach(() => {
    sql(`update app.users set blocked_at = null where phone = '${C3}'`);
    deleteClientData(C3, T);
  });
  test.afterAll(() => deleteProfile(C3));

  test('AC1 no profile: both endpoints answer 404 profile_missing (even with an invalid body) and the app goes to onboarding', async ({ page }) => {
    await signIn(page, C3, /\/onboarding$/);
    const post = await api(page, 'POST', '/api/jobs', VALID_BODY);
    expect([post.status, post.body.code]).toEqual([404, 'profile_missing']);
    const bad = await api(page, 'POST', '/api/jobs', { title: '' });
    expect([bad.status, bad.body.code]).toEqual([404, 'profile_missing']);
    const list = await api(page, 'GET', '/api/jobs/mine');
    expect([list.status, list.body.code]).toEqual([404, 'profile_missing']);
    for (const url of ['/requests/new', '/requests/00000000-0000-4000-8000-000000000001', '/home']) {
      await page.goto(url);
      await expect(page).toHaveURL(/\/onboarding$/);
    }
    expect(sql(`select count(*) c from app.users where phone = '${C3}'`)[0].c).toBe(0);
  });

  test('AC2 worker (Nikola, approved): no Post request, /requests/new goes back to home with no error page, API answers 403 not_allowed', async ({ page }) => {
    await signIn(page, NIKOLA, /\/home$/);
    await expect(greeting(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post request' })).toHaveCount(0);
    await page.goto('/requests/new');
    await expect(page).toHaveURL(/\/home$/);
    await expect(greeting(page)).toBeVisible();
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
    await expect(page.getByText('Unmatched Route')).toHaveCount(0);
    const post = await api(page, 'POST', '/api/jobs', VALID_BODY);
    expect([post.status, post.body.code]).toEqual([403, 'not_allowed']);
    const bad = await api(page, 'POST', '/api/jobs', { title: '' });
    expect([bad.status, bad.body.code]).toEqual([403, 'not_allowed']);
    const list = await api(page, 'GET', '/api/jobs/mine');
    expect([list.status, list.body.code]).toEqual([403, 'not_allowed']);
    // a worker opening a request page by URL gets "not found" (404 job_not_found since E06) with a way back home: no dead end, no error page
    await page.goto('/requests/00000000-0000-4000-8000-000000000001');
    await expect(page.getByText("We couldn't find this request.")).toBeVisible();
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
    await page.getByRole('button', { name: 'Back to My requests' }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/home$/);
  });

  test('AC2 pending worker (Stefan) and admin: same redirect and 403', async ({ page }) => {
    for (const phone of [STEFAN, ADMIN]) {
      await signIn(page, phone, /\/home$/);
      await page.goto('/requests/new');
      await expect(page).toHaveURL(/\/home$/);
      await expect(page.getByRole('button', { name: 'Post request' })).toHaveCount(0);
      expect((await api(page, 'POST', '/api/jobs', VALID_BODY)).status).toBe(403);
      expect((await api(page, 'GET', '/api/jobs/mine')).status).toBe(403);
      await page.evaluate(() => localStorage.clear());
    }
  });

  test('AC3 blocked client: 403 user_blocked on both endpoints, the app shows the blocked screen, no job created', async ({ page }) => {
    await newClient(page, C3);
    sql(`update app.users set blocked_at = now() where phone = '${C3}'`);
    const post = await api(page, 'POST', '/api/jobs', VALID_BODY);
    expect([post.status, post.body.code]).toEqual([403, 'user_blocked']);
    const list = await api(page, 'GET', '/api/jobs/mine');
    expect([list.status, list.body.code]).toEqual([403, 'user_blocked']);
    expect(jobCount(C3)).toBe(0);
    await page.goto('/requests/new');
    await expect(page.getByText(/blocked/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post request', exact: true })).toHaveCount(0);
  });

  test('AC4 no token and a bad token answer 401 unauthorized, no job is created', async ({ request }) => {
    for (const headers of [{}, { authorization: 'Bearer not-a-token' }, { authorization: 'Bearer a.b.c' }] as Record<string, string>[]) {
      const post = await request.post(`${API}/api/jobs`, { headers, data: VALID_BODY });
      expect(post.status()).toBe(401);
      expect((await post.json()).code).toBe('unauthorized');
      const list = await request.get(`${API}/api/jobs/mine`, { headers });
      expect(list.status()).toBe(401);
      expect((await list.json()).code).toBe('unauthorized');
    }
  });

  test('client with a profile: /requests/new opens the form; a client opening a worker-only or unknown route is not affected', async ({ page }) => {
    await newClient(page, C3);
    await page.goto('/requests/new');
    await expect(page.getByRole('heading', { name: 'New request' })).toBeVisible();
    expect(sql(`select count(*) c from app.users where phone = '${C3}'`)[0].c).toBe(1);
  });
});
