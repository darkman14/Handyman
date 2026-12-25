import { test } from '@playwright/test';
import { N_WORKER2 as C3, NIKOLA, areaIdByName, tradeIdByName, deleteProfile, expect, sql } from './e03-helpers';
import { api, deleteClientData, setHome, fillForm, insertBid, insertJob, jobCount, jobsOf, newClient, openForm, submitButton, field, watchPost } from './e04-helpers';

test.setTimeout(150_000);

const T = 'QA e04 0060';
const MSG = 'Rate your finished job before posting a new request.';
const BODY = { tradeId: tradeIdByName('Plumbing'), title: `${T} posted`, description: 'A valid description of a problem.', areaId: areaIdByName('Čubura'), street: 'Njegoševa', houseNumber: '1' };
const VALID = { trade: 'Plumbing', title: `${T} sink`, description: 'The kitchen sink drains very slowly.', street: 'Maksima Gorkog', house: '17' };

/** The client rates the worker on that job (their own rating exists, the worker's does not). */
const rate = (jobId: string) =>
  sql(
    `insert into app.ratings (id, job_id, rater_id, ratee_id, stars, created_at) select gen_random_uuid(), '${jobId}', ` +
      `(select id from app.users where phone = '${C3}'), (select id from app.users where phone = '${NIKOLA}'), 5, now()`,
  );

test.describe('US-0060 client who owes a rating cannot post', () => {
  test.beforeAll(() => deleteClientData(C3, 'QA e04%'));
  test.afterEach(() => deleteClientData(C3, 'QA e04%'));
  test.afterAll(() => deleteProfile(C3));

  test('AC1 a client with a Done job and no rating of their own sees the message near the button, keeps the typed values, no job is created, no retry on its own', async ({ page }) => {
    await newClient(page, C3);
    setHome(C3, areaIdByName('Đeram'));
    const done = insertJob(C3, { title: `${T} done`, status: 'Done' });
    insertBid(done, NIKOLA, { status: 'Accepted' });
    await page.reload();
    await openForm(page);
    await fillForm(page, { ...VALID, note: 'gate code 1234' });
    const bodies = await watchPost(page);
    await submitButton(page).click();
    const alert = page.getByRole('alert').filter({ hasText: MSG });
    await expect(alert).toBeVisible();
    await expect(field(page, 'Title')).toHaveValue(VALID.title);
    await expect(field(page, 'Note for the worker (optional)')).toHaveValue('gate code 1234');
    await expect(page).toHaveURL(/\/requests\/new$/);
    await expect(submitButton(page)).toBeEnabled();
    await page.waitForTimeout(1000);
    expect(bodies).toHaveLength(1);
    expect(jobCount(C3)).toBe(1);
    // the message belongs to the button area: it is rendered above Post request and below the last field
    const a = await alert.boundingBox();
    const b = await submitButton(page).boundingBox();
    expect(b!.y - a!.y).toBeLessThan(80);
  });

  test('AC2 the gate is checked before the body: an invalid body still gets 409 rating_pending', async ({ page }) => {
    await newClient(page, C3);
    insertJob(C3, { title: `${T} done`, status: 'Done' });
    const res = await api(page, 'POST', '/api/jobs', { ...BODY, houseNumber: '' });
    expect([res.status, res.body.code]).toEqual([409, 'rating_pending']);
    const empty = await api(page, 'POST', '/api/jobs', {});
    expect([empty.status, empty.body.code]).toEqual([409, 'rating_pending']);
    expect(jobCount(C3)).toBe(1);
  });

  test('AC3 a Done job with my own rating (the worker has not rated yet) does not block: the job is created from the form', async ({ page }) => {
    await newClient(page, C3);
    setHome(C3, areaIdByName('Đeram'));
    const done = insertJob(C3, { title: `${T} rated`, status: 'Done' });
    insertBid(done, NIKOLA, { status: 'Accepted' });
    rate(done);
    await page.reload();
    await openForm(page);
    await fillForm(page, VALID);
    await submitButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    expect(jobsOf(C3).map((j) => j.title)).toContain(VALID.title);
  });

  test('AC4 only Done jobs without my rating block: Open, Assigned, Closed and Cancelled jobs do not', async ({ page }) => {
    await newClient(page, C3);
    for (const s of ['Open', 'Assigned', 'Closed', 'Cancelled'] as const) insertJob(C3, { title: `${T} ${s}`, status: s });
    const res = await api(page, 'POST', '/api/jobs', BODY);
    expect(res.status).toBe(201);
    expect(jobCount(C3)).toBe(5);
  });

  test('two Done jobs, one rated by me and one not: gated', async ({ page }) => {
    await newClient(page, C3);
    const a = insertJob(C3, { title: `${T} rated`, status: 'Done' });
    insertBid(a, NIKOLA, { status: 'Accepted' });
    rate(a);
    insertJob(C3, { title: `${T} unrated`, status: 'Done' });
    const res = await api(page, 'POST', '/api/jobs', BODY);
    expect([res.status, res.body.code]).toEqual([409, 'rating_pending']);
  });
});
