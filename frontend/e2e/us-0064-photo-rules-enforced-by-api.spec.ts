import { test, type Page } from '@playwright/test';
import { CORS, N_WORKER2 as C3, NIKOLA, deleteProfile, expect, signIn } from './e03-helpers';
import { PETAR, addPhotos, api, deleteClientData, insertJob, makeImage, newClient, photoCount, uploadViaApi } from './e04-helpers';

test.setTimeout(150_000);

const T = 'QA e04 0064';
const INVALID = "This file can't be added. Use a JPEG, PNG, WebP or HEIC photo up to 10 MB.";
const alertWith = (page: Page, t: string | RegExp) => page.getByRole('alert').filter({ hasText: t });
const thumbs = (page: Page) => page.getByRole('button', { name: /^Photo \d+ of \d+$/ }).filter({ visible: true });
const jpeg = (page: Page, n = 1) => makeImage(page, 'image/jpeg', 80 + n, 60, `photo-${n}`);

async function openJobPage(page: Page, id: string) {
  await page.goto(`/requests/${id}`);
  await expect(page.getByRole('button', { name: 'Add photos', exact: true }).filter({ visible: true })).toBeVisible();
}

test.describe('US-0064 photo rules enforced by the API (as the app shows them)', () => {
  test.beforeAll(() => deleteClientData(C3, 'QA e04%'));
  test.afterEach(() => deleteClientData(C3, 'QA e04%'));
  test.afterAll(() => deleteProfile(C3));

  test('AC1 a 6th photo is refused by the real API with 409 photo_limit_reached; the job keeps 5', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} limit` });
    for (let i = 1; i <= 5; i++) expect(await uploadViaApi(page, id, await jpeg(page, i))).toBe(201);
    const res = await api(page, 'POST', `/api/jobs/${id}/photos/upload-url`, { contentType: 'image/jpeg', sizeBytes: 1000 });
    expect([res.status, res.body.code]).toEqual([409, 'photo_limit_reached']);
    expect(photoCount(C3)).toBe(5);
  });

  test('AC1 app reaction: photo_limit_reached shows "You can add up to 5 photos." and reloads the photo list', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} limit app` });
    await page.reload();
    await uploadViaApi(page, id, await jpeg(page, 1));
    await openJobPage(page, id);
    let detailCalls = 0;
    await page.route(`**/api/jobs/${id}`, (route) => {
      if (route.request().method() === 'GET') detailCalls++;
      return route.fallback();
    });
    await page.route(`**/api/jobs/${id}/photos/upload-url`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 409, headers: CORS, contentType: 'application/problem+json', body: JSON.stringify({ status: 409, code: 'photo_limit_reached' }) })
        : route.fallback(),
    );
    await addPhotos(page, [await jpeg(page, 2)]);
    await expect(alertWith(page, 'You can add up to 5 photos.')).toBeVisible();
    await expect.poll(() => detailCalls).toBeGreaterThanOrEqual(1);
    await expect(thumbs(page)).toHaveCount(1);
  });

  test('AC2 not my job, a missing job and a worker: 404 job_not_found, 404, 403 not_allowed; no photo is created', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} owner` });
    await page.evaluate(() => localStorage.clear());
    await signIn(page, PETAR, /\/home$/);
    const other = await api(page, 'POST', `/api/jobs/${id}/photos/upload-url`, { contentType: 'image/jpeg', sizeBytes: 1000 });
    expect([other.status, other.body.code]).toEqual([404, 'job_not_found']);
    const none = await api(page, 'POST', '/api/jobs/00000000-0000-4000-8000-00000000abcd/photos/upload-url', { contentType: 'image/jpeg', sizeBytes: 1000 });
    expect(none.status).toBe(404);
    await page.evaluate(() => localStorage.clear());
    await signIn(page, NIKOLA, /\/home$/);
    const worker = await api(page, 'POST', `/api/jobs/${id}/photos/upload-url`, { contentType: 'image/jpeg', sizeBytes: 1000 });
    expect([worker.status, worker.body.code]).toEqual([403, 'not_allowed']);
    expect(photoCount(C3)).toBe(0);
  });

  test('AC3 a job that is not Open answers 409 job_not_open; the app says so in words', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} done`, status: 'Done' });
    const res = await api(page, 'POST', `/api/jobs/${id}/photos/upload-url`, { contentType: 'image/jpeg', sizeBytes: 1000 });
    expect([res.status, res.body.code]).toEqual([409, 'job_not_open']);
    const open = insertJob(C3, { title: `${T} open then closed` });
    await openJobPage(page, open);
    await page.route(`**/api/jobs/${open}/photos/upload-url`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 409, headers: CORS, contentType: 'application/problem+json', body: JSON.stringify({ status: 409, code: 'job_not_open' }) })
        : route.fallback(),
    );
    await addPhotos(page, [await jpeg(page, 1)]);
    await expect(alertWith(page, 'Photos can only be added while the request is open.')).toBeVisible();
  });

  test('AC4 a text file, an SVG and a PDF are refused with the file message and never appear as a photo', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} types` });
    await page.reload();
    await openJobPage(page, id);
    const bad = [
      { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
      { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') },
      { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') },
    ];
    for (const f of bad) {
      await addPhotos(page, [f]);
      await expect(alertWith(page, INVALID).last(), f.name).toBeVisible();
      await expect(thumbs(page)).toHaveCount(0);
      expect(photoCount(C3)).toBe(0);
    }
  });

  test('AC4 a file named .jpg with PDF content is not shown as a photo', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} fake jpg` });
    await page.reload();
    await openJobPage(page, id);
    await addPhotos(page, [{ name: 'fake.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('%PDF-1.4 not an image') }]);
    // Either the app or the API refuses it, or it is stored but must never render as a broken image.
    await page.waitForTimeout(1500);
    const broken = await page.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.offsetParent !== null && i.complete && i.naturalWidth === 0).length);
    expect(broken).toBe(0);
  });

  test('AC4 a file over 10 MB is refused and never appears; the API refuses it with 400 validation_failed', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} big` });
    await page.reload();
    await openJobPage(page, id);
    const tooBig = 10 * 1024 * 1024 + 1;
    const res = await api(page, 'POST', `/api/jobs/${id}/photos/upload-url`, { contentType: 'image/jpeg', sizeBytes: tooBig });
    expect(res.status).toBe(400);
    await addPhotos(page, [{ name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(tooBig, 7) }]);
    await expect(alertWith(page, INVALID)).toBeVisible();
    await expect(thumbs(page)).toHaveCount(0);
    expect(photoCount(C3)).toBe(0);
  });

  test('AC4 HEIC (header is real, picture data is not): the type is accepted by the API and the photo is stored; a browser that cannot draw it must not show a broken image', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} heic` });
    await page.reload();
    await openJobPage(page, id);
    await addPhotos(page, [{ name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(16)]) }]);
    await expect.poll(() => photoCount(C3)).toBe(1);
    await page.waitForTimeout(1000);
    const broken = await page.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.offsetParent !== null && i.complete && i.naturalWidth === 0).length);
    expect(broken, 'a stored HEIC that the browser cannot decode shows as a broken image').toBe(0);
  });

  test('other errors on the request page say "Something went wrong. Try again." (US-0064 UI notes)', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} 500` });
    await page.reload();
    await openJobPage(page, id);
    await page.route(`**/api/jobs/${id}/photos/upload-url`, (route) =>
      route.request().method() === 'POST' ? route.fulfill({ status: 500, headers: CORS, body: '' }) : route.fallback(),
    );
    await addPhotos(page, [await jpeg(page, 1)]);
    await expect(alertWith(page, 'Something went wrong. Try again.')).toBeVisible();
  });

  test('a failed Storage upload on the request page leaves no photo and lets me try again', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} put` });
    await page.reload();
    await openJobPage(page, id);
    let fail = true;
    await page.route('**/storage/v1/**', (route) => (route.request().method() === 'PUT' && fail ? route.abort('failed') : route.fallback()));
    await addPhotos(page, [await jpeg(page, 1)]);
    await expect(alertWith(page, /Something went wrong|couldn't be uploaded/)).toBeVisible();
    await expect(thumbs(page)).toHaveCount(0);
    fail = false;
    await addPhotos(page, [await jpeg(page, 1)]);
    await expect(thumbs(page)).toHaveCount(1);
    await expect(alertWith(page, /Something went wrong|couldn't be uploaded/)).toHaveCount(0);
  });
});
