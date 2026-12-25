import { test, type Page } from '@playwright/test';
import {
  ADMIN, ANA, API, IVANA, JELENA, MARKO, NIKOLA, PETAR, STEFAN, T6, api, bid6, bidStatuses, cleanup6, confirmHire, expect, hire6, hireButton, home, insertBid5, insertJob5, job6, jobRow,
  nextJobJson, openRequest, setBlocked, text, withdrawBid6, type J6, MILAN,
  CUBURA,
} from './e06-helpers';

test.setTimeout(240_000);

const P = '0078';
const jobs: Record<string, J6> = {};
const bids: Record<string, Record<string, string>> = {};
const hirePath = (id: string) => `/api/jobs/${id}/hire`;

async function noToken(page: Page, path: string) {
  return page.evaluate(
    async ({ API, path }) => (await fetch(`${API}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bidId: '00000000-0000-0000-0000-000000000001' }) })).status,
    { API, path },
  );
}

test.describe('US-0078 hire rules are enforced by the API (as the app sees them)', () => {
  test.beforeAll(() => {
    cleanup6(P);
    setBlocked(PETAR, false);
    setBlocked(STEFAN, false);
    const mk = (k: string, o: Parameters<typeof job6>[1] = {}) => (jobs[k] = job6(`${P} ${k}`, o));
    mk('main');
    bids.main = {
      jelena: bid6(jobs.main.id, JELENA, { minutesAgo: 5 }),
      nikola: bid6(jobs.main.id, NIKOLA, { minutesAgo: 6 }),
      marko: bid6(jobs.main.id, MARKO, { status: 'Withdrawn' }),
    };
    mk('rules');
    bids.rules = {
      jelena: bid6(jobs.rules.id, JELENA, { minutesAgo: 5 }),
      marko: bid6(jobs.rules.id, MARKO, { status: 'Withdrawn' }),
      stefan: bid6(jobs.rules.id, STEFAN, { minutesAgo: 6 }),
    };
    mk('other');
    bids.other = { nikola: bid6(jobs.other.id, NIKOLA, { minutesAgo: 6 }) };
    mk('assigned', { status: 'Assigned' });
    bids.assigned = { jelena: bid6(jobs.assigned.id, JELENA, { minutesAgo: 5 }), nikola: bid6(jobs.assigned.id, NIKOLA, { minutesAgo: 6 }) };
    hire6(jobs.assigned.id, bids.assigned.jelena);
    // Marko-matched electrical jobs (Bezanijska kosa): one open, one assigned to Nikola
    jobs.mOpen = insertJob5({ title: `${T6} ${P} marko open`, trade: 'Electrical' });
    jobs.mAssigned = insertJob5({ title: `${T6} ${P} marko assigned`, trade: 'Electrical', status: 'Assigned' });
    bids.mAssigned = { nikola: insertBid5(jobs.mAssigned.id, NIKOLA, { minutesAgo: 3 }), jelena: insertBid5(jobs.mAssigned.id, JELENA, { minutesAgo: 4 }) };
    hire6(jobs.mAssigned.id, bids.mAssigned.jelena);
    // Ivana owes a rating (seeded) and has her own Open job with a bid
    jobs.ivana = insertJob5({ title: `${T6} ${P} ivana`, client: IVANA, trade: 'Appliance repair', areaId: CUBURA });
    bids.ivana = { jelena: bid6(jobs.ivana.id, JELENA, { minutesAgo: 5 }) };
  });
  test.afterAll(() => {
    setBlocked(PETAR, false);
    setBlocked(STEFAN, false);
    cleanup6(P);
  });

  test('AC1 hire answers 200 in the client shape (assigned, Hired / Not selected, withdrawn bid not returned); My requests agrees; no phone on any other bid', async ({ page }) => {
    await home(page, ANA);
    await openRequest(page, jobs.main.id);
    await expect(page.getByRole('heading', { name: 'Bids (2)' }).filter({ visible: true })).toBeVisible();
    const answer = page.waitForResponse((r) => r.url().endsWith(hirePath(jobs.main.id)) && r.request().method() === 'POST');
    await hireButton(page, 'Jelena').click();
    await confirmHire(page).click();
    const res = await answer;
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('assigned');
    expect(body.bids.map((b: any) => [b.workerName, b.status]).sort()).toEqual([['Jelena Petrović', 'accepted'], ['Nikola Đorđević', 'rejected']]);
    const nikola = body.bids.find((b: any) => b.status === 'rejected');
    expect(JSON.stringify(nikola)).not.toMatch(/phone/i);
    expect(body.bids.find((b: any) => b.status === 'accepted').workerPhone).toBe('+381600000102');
    const st = bidStatuses(jobs.main.id);
    expect(st[bids.main.marko]).toBe('Withdrawn');
    await expect(text(page, 'You hired Jelena.')).toBeVisible();
    const mine = await api(page, 'GET', '/api/jobs/mine');
    expect(mine.status).toBe(200);
    expect(mine.text).not.toMatch(/phone/i);
    const row = (mine.body.items ?? mine.body).find((j: any) => j.id === jobs.main.id);
    expect(row.status).toBe('assigned');
    expect(Number(row.bidCount)).toBe(2);
  });

  test('AC2 only a signed-in client may hire: worker and admin get 403 not_allowed, no token 401, blocked client 403 user_blocked; nothing changes', async ({ page, browser }) => {
    await home(page, MARKO);
    const w = await api(page, 'POST', hirePath(jobs.rules.id), { bidId: bids.rules.jelena });
    expect([w.status, w.body.code]).toEqual([403, 'not_allowed']);
    expect(await noToken(page, hirePath(jobs.rules.id))).toBe(401);
    const adminCtx = await browser.newContext({ baseURL: 'http://localhost:8081' });
    const admin = await adminCtx.newPage();
    await home(admin, ADMIN).catch(() => undefined);
    const a = await api(admin, 'POST', hirePath(jobs.rules.id), { bidId: bids.rules.jelena });
    expect([a.status, a.body.code]).toEqual([403, 'not_allowed']);
    await adminCtx.close();
    const petarCtx = await browser.newContext({ baseURL: 'http://localhost:8081' });
    const petar = await petarCtx.newPage();
    await home(petar, PETAR);
    setBlocked(PETAR, true);
    try {
      const b = await api(petar, 'POST', hirePath(jobs.rules.id), { bidId: bids.rules.jelena });
      expect([b.status, b.body.code]).toEqual([403, 'user_blocked']);
    } finally {
      setBlocked(PETAR, false);
      await petarCtx.close();
    }
    expect(jobRow(jobs.rules.id).status).toBe('Open');
    expect(bidStatuses(jobs.rules.id)[bids.rules.jelena]).toBe('Active');
  });

  test('AC3 body, job and state checks: 400 validation_failed names bidId; another client\'s job is not found; a job that is not Open gives 409 job_not_open', async ({ page, browser }) => {
    await home(page, ANA);
    for (const body of [{}, { bidId: 'not-a-guid' }, { bidId: 123 }, { bidId: '' }, { bidId: null }]) {
      const r = await api(page, 'POST', hirePath(jobs.rules.id), body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.body.code).toBe('validation_failed');
      expect(JSON.stringify(r.body.errors ?? {}).toLowerCase()).toContain('bidid');
    }
    const unknown = await api(page, 'POST', hirePath('0b9c6a3e-1111-4222-8333-444455556666'), { bidId: bids.rules.jelena });
    expect([unknown.status, unknown.body.code]).toEqual([404, 'job_not_found']);
    const notGuid = await api(page, 'POST', hirePath('not-a-guid'), { bidId: bids.rules.jelena });
    expect(notGuid.status).toBe(404);
    const closed = await api(page, 'POST', hirePath(jobs.assigned.id), { bidId: bids.assigned.nikola });
    expect([closed.status, closed.body.code]).toEqual([409, 'job_not_open']);
    // Milan hires on Ana's job; the page also says "not found"
    const milan = await browser.newContext({ baseURL: 'http://localhost:8081' });
    const m = await milan.newPage();
    await home(m, MILAN);
    const r = await api(m, 'POST', hirePath(jobs.rules.id), { bidId: bids.rules.jelena });
    expect([r.status, r.body.code]).toEqual([404, 'job_not_found']);
    await m.goto(`/requests/${jobs.rules.id}`);
    await expect(text(m, "We couldn't find this request.")).toBeVisible();
    await milan.close();
    expect(jobRow(jobs.rules.id).status).toBe('Open');
    expect(bidStatuses(jobs.assigned.id)[bids.assigned.nikola]).toBe('Rejected');
  });

  test('AC4 an unknown bid, another job\'s bid or a blocked worker\'s bid is 404 bid_not_found; a withdrawn bid is 409 bid_not_active; the job stays Open', async ({ page }) => {
    await home(page, ANA);
    const unknown = await api(page, 'POST', hirePath(jobs.rules.id), { bidId: '0b9c6a3e-1111-4222-8333-444455556666' });
    expect([unknown.status, unknown.body.code]).toEqual([404, 'bid_not_found']);
    const other = await api(page, 'POST', hirePath(jobs.rules.id), { bidId: bids.other.nikola });
    expect([other.status, other.body.code]).toEqual([404, 'bid_not_found']);
    const withdrawn = await api(page, 'POST', hirePath(jobs.rules.id), { bidId: bids.rules.marko });
    expect([withdrawn.status, withdrawn.body.code]).toEqual([409, 'bid_not_active']);
    setBlocked(STEFAN, true);
    try {
      const blocked = await api(page, 'POST', hirePath(jobs.rules.id), { bidId: bids.rules.stefan });
      expect([blocked.status, blocked.body.code]).toEqual([404, 'bid_not_found']);
      await openRequest(page, jobs.rules.id);
      await expect(text(page, 'Stefan Ilić')).toHaveCount(0);
    } finally {
      setBlocked(STEFAN, false);
    }
    expect(jobRow(jobs.rules.id).status).toBe('Open');
  });

  test('AC5 an Assigned job is not in Open jobs; its rejected bid shows Not selected without Withdraw; the bid form refuses; a client who owes a rating can still hire', async ({ page, browser }) => {
    // Marko: the open job is listed, the assigned one is not
    await home(page, MARKO);
    await expect(page.getByRole('button', { name: new RegExp(`^Open job #\\d+ ${T6} ${P} marko open$`) }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`${T6} ${P} marko assigned`) }).filter({ visible: true })).toHaveCount(0);
    // Marko opening the bid route of the Assigned job (no bid of his)
    await page.goto(`/jobs/${jobs.mAssigned.id}/bid`);
    await expect(page.getByText(/no longer open|find this job/i).filter({ visible: true }).first()).toBeVisible();
    // Nikola: rejected bid has no Withdraw; withdraw through the API is 409 job_not_open
    const nik = await browser.newContext({ baseURL: 'http://localhost:8081' });
    const n = await nik.newPage();
    await home(n, NIKOLA);
    const row = n.getByRole('button', { name: new RegExp(`^Open job #${jobs.mAssigned.number} `) }).filter({ visible: true });
    await expect(row).toBeVisible();
    await expect(n.getByRole('button', { name: new RegExp(`^Withdraw bid, #${jobs.mAssigned.number} `) }).filter({ visible: true })).toHaveCount(0);
    const w = await api(n, 'DELETE', `/api/bids/${bids.mAssigned.nikola}`);
    expect([w.status, w.body.code]).toEqual([409, 'job_not_open']);
    const send = await api(n, 'POST', `/api/jobs/${jobs.assigned.id}/bids`, { arrivalWindowStart: '2027-01-10T10:00:00Z', arrivalWindowEnd: '2027-01-10T12:00:00Z', diagnosticFee: 1, hourlyRate: 1 });
    expect([send.status, send.body.code]).toEqual([409, 'job_not_open']);
    await nik.close();
    // Ivana owes a rating and hires
    const iv = await browser.newContext({ baseURL: 'http://localhost:8081' });
    const i = await iv.newPage();
    await home(i, IVANA);
    await openRequest(i, jobs.ivana.id);
    await hireButton(i, 'Jelena').click();
    await confirmHire(i).click();
    await expect(text(i, 'You hired Jelena.')).toBeVisible();
    expect(jobRow(jobs.ivana.id).status).toBe('Assigned');
    await iv.close();
  });
});
