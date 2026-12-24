import { test, type Page } from '@playwright/test';
import { api } from './e04-helpers';
import {
  ERROR, MARKO, PETAR, TITLE, bidCount, bidRows, cleanup5, expect, field, fillBid, home, insertBid5, insertJob5, localParts, openBidForm, openRow, sendButton, setBlocked, setStatus, sql, validBid,
} from './e05-helpers';

test.setTimeout(180_000);
test.describe.configure({ mode: 'serial' });

const T = `${TITLE} 0073`;
const msg = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true });
const alertWith = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text }).filter({ visible: true });
const win = (startMs: number, hours: number) => ({
  arrivalWindowStart: new Date(startMs).toISOString(), arrivalWindowEnd: new Date(startMs + hours * 3_600_000).toISOString(), diagnosticFee: 100, hourlyRate: 200, note: null,
});
const DAY = 86_400_000;

type J = { id: string; number: number };
const jobs: Record<string, J> = {};

test.describe('US-0073 bid rules are enforced', () => {
  test.beforeAll(() => {
    cleanup5();
    for (const k of ['limits', 'already', 'closed', 'hidden', 'parallel', 'doubletap', 'utc', 'boundary']) jobs[k] = insertJob5({ title: `${T} ${k}` });
    jobs.unmatched = insertJob5({ title: `${T} unmatched`, trade: 'Painting' });
  });
  test.afterAll(() => {
    setBlocked(PETAR, false);
    cleanup5();
  });

  test('AC1 the form checks the limits before sending and the API refuses what slips through; an overnight UTC window is valid, the same-day reverse is not', async ({ page }) => {
    let posts = 0;
    await page.route('**/api/jobs/*/bids', (route) => {
      if (route.request().method() === 'POST') posts++;
      return route.fallback();
    });
    await home(page, MARKO);
    await openBidForm(page, `${T} limits`);
    const tomorrow = localParts(1, 10).date;
    // start in the past (yesterday)
    await fillBid(page, validBid({ fromDate: localParts(-1, 10).date, toDate: localParts(-1, 10).date }));
    await sendButton(page).click();
    await expect(msg(page, "The start can't be in the past")).toBeVisible();
    // start more than 30 days ahead
    const far = localParts(31, 10).date;
    await fillBid(page, { fromDate: far, toDate: far });
    await sendButton(page).click();
    await expect(msg(page, 'Pick a start within the next 30 days')).toBeVisible();
    // 12 h + 1 min is too long
    await fillBid(page, { fromDate: tomorrow, toDate: tomorrow, fromTime: '08:00', toTime: '20:01' });
    await sendButton(page).click();
    await expect(msg(page, 'The window can be at most 12 hours')).toBeVisible();
    // exact 12 h passes the window check (money still invalid below, so nothing is sent)
    await fillBid(page, { toTime: '20:00', fee: '100001', rate: '0', note: 'x'.repeat(501) });
    await sendButton(page).click();
    await expect(msg(page, 'The window can be at most 12 hours')).toHaveCount(0);
    await expect(msg(page, 'The end must be after the start')).toHaveCount(0);
    await expect(msg(page, 'Enter an amount from 0 to 100,000')).toBeVisible();
    await expect(msg(page, 'Enter an amount from 1 to 100,000')).toBeVisible();
    await expect(msg(page, 'The note can be at most 500 characters')).toBeVisible();
    expect(posts).toBe(0);
    expect(bidCount(jobs.limits.id)).toBe(0);
    await page.reload(); // since E06 a direct open of the bid route shows the bid form again (no bounce home), no error page
    await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+\/bid$/);
    await expect(page.getByRole('heading', { name: 'Send a bid' })).toBeVisible();
    await expect(page.getByText(ERROR)).toHaveCount(0);
  });

  test('AC1 server limits through the API: boundaries, UTC overnight window 201, same-day reverse 400 naming the end', async ({ page }) => {
    await home(page, MARKO);
    const base = Date.now();
    const bad = await api(page, 'POST', `/api/jobs/${jobs.utc.id}/bids`, win(base + DAY, -1));
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toContain('arrivalWindowEnd');
    for (const [body, field] of [
      [{ ...win(base - 5 * 60_000, 2) }, 'arrivalWindowStart'],
      [{ ...win(base + 31 * DAY, 2) }, 'arrivalWindowStart'],
      [{ ...win(base + DAY, 12.02) }, 'arrivalWindowEnd'],
      [{ ...win(base + DAY, 2), diagnosticFee: 100_001 }, 'diagnosticFee'],
      [{ ...win(base + DAY, 2), diagnosticFee: -1 }, 'diagnosticFee'],
      [{ ...win(base + DAY, 2), hourlyRate: 0 }, 'hourlyRate'],
      [{ ...win(base + DAY, 2), note: 'x'.repeat(501) }, 'note'],
    ] as const) {
      const r = await api(page, 'POST', `/api/jobs/${jobs.utc.id}/bids`, body);
      expect(r.status, field).toBe(400);
      expect(r.body.code).toBe('validation_failed');
      expect(JSON.stringify(r.body)).toContain(field);
    }
    expect(bidCount(jobs.utc.id)).toBe(0);
    // 22:00 UTC to 00:00 UTC of the next day
    const d = new Date(base + 2 * DAY);
    const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 22);
    const ok = await api(page, 'POST', `/api/jobs/${jobs.utc.id}/bids`, win(start, 2));
    expect(ok.status).toBe(201);
    expect(new Date(ok.body.arrivalWindowEnd).getUTCDate()).not.toBe(new Date(ok.body.arrivalWindowStart).getUTCDate());
    // exactly 12 hours is accepted; 12 h + 1 min refused (other job)
    const edge = await api(page, 'POST', `/api/jobs/${jobs.boundary.id}/bids`, win(base + DAY, 12));
    expect(edge.status).toBe(201);
    expect(String(bidRows(jobs.boundary.id)[0].diagnostic_fee)).toBe('100');
  });

  test('AC2 a second bid is 409 already_bid, shown as "You already sent a bid for this job.", values kept, first bid unchanged', async ({ page }) => {
    await home(page, MARKO);
    await openBidForm(page, `${T} already`);
    await fillBid(page, validBid({ fee: '777' }));
    insertBid5(jobs.already.id, MARKO, { fee: 111 }); // sent from another device meanwhile
    await sendButton(page).click();
    await expect(alertWith(page, 'You already sent a bid for this job.')).toBeVisible();
    await expect(field(page, 'Diagnostic fee (RSD)')).toHaveValue('777');
    expect(bidCount(jobs.already.id)).toBe(1);
    expect(String(bidRows(jobs.already.id)[0].diagnostic_fee)).toBe('111');
  });

  test('AC3 parallel identical bids: exactly one 201 and the others 409 already_bid; a double click on Send bid sends one request', async ({ page }) => {
    await home(page, MARKO);
    const statuses = await page.evaluate(
      async ({ id, body }) => {
        const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
        const t = JSON.parse(localStorage.getItem(key)!).access_token as string;
        const go = () => fetch(`http://127.0.0.1:5080/api/jobs/${id}/bids`, { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.status);
        return Promise.all([go(), go(), go(), go()]);
      },
      { id: jobs.parallel.id, body: win(Date.now() + DAY, 2) },
    );
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(3);
    expect(bidCount(jobs.parallel.id)).toBe(1);
    // double tap in the app
    let posts = 0;
    await page.route('**/api/jobs/*/bids', async (route) => {
      if (route.request().method() === 'POST') {
        posts++;
        await new Promise((r) => setTimeout(r, 500));
      }
      return route.fallback();
    });
    await page.reload();
    await openBidForm(page, `${T} doubletap`);
    await fillBid(page, validBid());
    await sendButton(page).dblclick();
    await expect(page).toHaveURL(/\/home$/);
    expect(posts).toBe(1);
    expect(bidCount(jobs.doubletap.id)).toBe(1);
  });

  test('AC4 a job that is no longer open: 409 job_not_open, "This job is no longer open." and the job leaves Open jobs', async ({ page }) => {
    await home(page, MARKO);
    await openBidForm(page, `${T} closed`);
    await fillBid(page, validBid());
    setStatus(jobs.closed.id, 'Cancelled');
    await sendButton(page).click();
    await expect(alertWith(page, 'This job is no longer open.')).toBeVisible();
    await expect(field(page, 'Note (optional)')).toHaveValue('I bring spare switches');
    expect(bidCount(jobs.closed.id)).toBe(0);
    const r = await api(page, 'POST', `/api/jobs/${jobs.closed.id}/bids`, win(Date.now() + DAY, 2));
    expect([r.status, r.body.code]).toEqual([409, 'job_not_open']);
    await page.getByRole('button', { name: 'Cancel', exact: true }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(openRow(page, `${T} closed`)).toHaveCount(0);
  });

  test('AC5 unknown, unmatched or blocked-client job is 404 job_not_found and nothing is created; the form shows "We couldn\'t find this job."', async ({ page }) => {
    await home(page, MARKO);
    const unknown = await api(page, 'POST', '/api/jobs/00000000-0000-4000-8000-000000000000/bids', win(Date.now() + DAY, 2));
    expect([unknown.status, unknown.body.code]).toEqual([404, 'job_not_found']);
    const unmatched = await api(page, 'POST', `/api/jobs/${jobs.unmatched.id}/bids`, win(Date.now() + DAY, 2));
    expect([unmatched.status, unmatched.body.code]).toEqual([404, 'job_not_found']);
    const notGuid = await api(page, 'POST', '/api/jobs/not-a-guid/bids', win(Date.now() + DAY, 2));
    expect(notGuid.status).toBe(404);
    expect(bidCount(jobs.unmatched.id)).toBe(0);
    // the client of an open job gets blocked while the form is open
    await page.reload();
    await openBidForm(page, `${T} hidden`);
    await fillBid(page, validBid());
    const owner = bidOwnerBlock(jobs.hidden.id);
    try {
      await sendButton(page).click();
      await expect(alertWith(page, "We couldn't find this job.")).toBeVisible();
      await page.getByRole('button', { name: 'Back to Open jobs', exact: true }).filter({ visible: true }).click();
      await expect(page).toHaveURL(/\/home$/);
    } finally {
      owner();
    }
    expect(bidCount(jobs.hidden.id)).toBe(0);
  });

  test('AC1 a non-integer or wrongly typed amount is 400 validation_failed naming the field (BUG-0072)', async ({ page }) => {
    await home(page, MARKO);
    for (const [patch, name] of [
      [{ hourlyRate: 1.5 }, 'hourlyRate'],
      [{ diagnosticFee: 1500.5 }, 'diagnosticFee'],
      [{ diagnosticFee: 'abc' }, 'diagnosticFee'],
    ] as const) {
      const r = await api(page, 'POST', `/api/jobs/${jobs.limits.id}/bids`, { ...win(Date.now() + DAY, 2), ...patch });
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.body), name).toContain(name);
    }
    expect(bidCount(jobs.limits.id)).toBe(0);
  });
});

/** Blocks the owner of a job (Ana) for the duration of the call; returns the undo. */
function bidOwnerBlock(jobId: string): () => void {
  sql(`update app.users set blocked_at = now() where id = (select client_id from app.jobs where id = '${jobId}') returning id`);
  return () => void sql(`update app.users set blocked_at = null where id = (select client_id from app.jobs where id = '${jobId}') returning id`);
}
