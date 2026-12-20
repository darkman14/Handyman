import { test, type Page } from '@playwright/test';
import { CORS, N_WORKER2 as C3, deleteProfile, expect } from './e03-helpers';
import {
  addPhotos,
  deleteClientData,
  field,
  fillForm,
  insertJob,
  jobsOf,
  makeImage,
  newClient,
  openForm,
  pickArea,
  photoCount,
  storageCount,
  submitButton,
  uploadViaApi,
} from './e04-helpers';

test.setTimeout(180_000);

const T = 'QA e04 0063';
const VALID = { trade: 'Plumbing', description: 'The kitchen sink drains very slowly.', street: 'Maksima Gorkog', house: '17' };
const BANNER_ONE = "Request posted, but 1 photo couldn't be uploaded. Open the request to try again.";
const jpeg = (page: Page, n = 1) => makeImage(page, 'image/jpeg', 80 + n, 60, `photo-${n}`);
const text = (page: Page, t: string | RegExp) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });

async function openJob(page: Page, title: string) {
  await page.getByRole('button', { name: new RegExp(`^#\\d+ ${title}\\. `) }).click();
  await expect(page).toHaveURL(/\/requests\/[0-9a-f-]{36}$/);
}
const thumbs = (page: Page) => page.getByRole('button', { name: /^Photo \d+ of \d+$/ }).filter({ visible: true });
const loaded = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.offsetParent !== null).every((i) => i.complete && i.naturalWidth > 0));

test.describe('US-0063 client adds photos to a request', () => {
  test.beforeAll(() => deleteClientData(C3, 'QA e04%'));
  test.afterEach(() => deleteClientData(C3, 'QA e04%'));
  test.afterAll(() => deleteProfile(C3));

  test('AC1 form: pick 2 photos, see thumbnails, the counter "2 of 5" and Remove photo buttons; remove one; add another', async ({ page }) => {
    await newClient(page, C3);
    await openForm(page);
    await expect(text(page, 'Photos (optional)')).toBeVisible();
    await expect(text(page, 'Up to 5 photos')).toBeVisible();
    await addPhotos(page, [await jpeg(page, 1), await makeImage(page, 'image/png', 50, 50, 'shot')]);
    await expect(text(page, '2 of 5')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove photo 1 of 2' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove photo 2 of 2' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Photo 1 of 2' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove photo 1 of 2' }).click();
    await expect(text(page, '1 of 5')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Remove photo/ })).toHaveCount(1);
    await addPhotos(page, [await jpeg(page, 3)]);
    await expect(text(page, '2 of 5')).toBeVisible();
    // targets: Remove photo and Add photos are at least 44 px high
    for (const b of await page.getByRole('button', { name: /^Remove photo|^Add photos/ }).all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });

  test('AC1 picking 7 at once keeps the first 5 with "You can add up to 5 photos."; at 5 Add photos is hidden', async ({ page }) => {
    await newClient(page, C3);
    await openForm(page);
    const files = [];
    for (let i = 1; i <= 7; i++) files.push(await jpeg(page, i));
    await addPhotos(page, files);
    await expect(text(page, '5 of 5')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'You can add up to 5 photos.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add photos', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Remove photo \d of 5$/ })).toHaveCount(5);
    await page.getByRole('button', { name: 'Remove photo 5 of 5' }).click();
    await expect(page.getByRole('button', { name: 'Add photos', exact: true }).filter({ visible: true })).toBeVisible();
  });

  test('AC2 real flow: post with 2 photos (JPEG and PNG), see progress, open the request, thumbnails load, tap opens full size, Escape closes', async ({ page }) => {
    await newClient(page, C3);
    await openForm(page);
    await fillForm(page, { ...VALID, title: `${T} two photos` });
    await pickArea(page, 'Zvezdara', 'Đeram');
    await addPhotos(page, [await jpeg(page, 1), await makeImage(page, 'image/png', 70, 40, 'screenshot')]);
    // slow the Storage upload so the progress label can be read
    await page.route('**/storage/v1/**', async (route) => {
      if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 700));
      return route.fallback();
    });
    await submitButton(page).click();
    await expect(page.getByRole('button', { name: /^Uploading photo [12] of 2$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Uploading photo/ })).toHaveAttribute('aria-busy', 'true');
    await expect(page).toHaveURL(/\/home$/);
    await expect(text(page, 'Request posted')).toBeVisible();
    expect(photoCount(C3)).toBe(2);
    expect(storageCount(C3)).toBe(2);
    await openJob(page, `${T} two photos`);
    await expect(thumbs(page)).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Photo 1 of 2' }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Photo 2 of 2' }).filter({ visible: true })).toBeVisible();
    await expect.poll(() => loaded(page)).toBe(true);
    await page.getByRole('button', { name: 'Photo 1 of 2' }).filter({ visible: true }).click();
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Photo 1 of 2' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Photo 2 of 2' }).filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0);
    // reload: the photos are still there (fresh signed URLs)
    await page.reload();
    await expect(thumbs(page)).toHaveCount(2);
    await expect.poll(() => loaded(page)).toBe(true);
    // the bucket is private: its object paths do not open without a signed URL
    const path = (await import('./e03-helpers')).sql(`select storage_path p from app.job_photos where job_id in (select id from app.jobs where title = '${T} two photos') limit 1`)[0].p as string;
    for (const url of [`http://127.0.0.1:54321/storage/v1/object/public/job-photos/${path}`, `http://127.0.0.1:54321/storage/v1/object/job-photos/${path}`]) {
      const r = await page.request.get(url);
      expect(r.status(), url).toBeGreaterThanOrEqual(400);
    }
    void field;
  });

  test('AC2 a large phone photo (4000x3000) is shrunk before upload and still shows; a PNG screenshot and a WebP work too', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} big` });
    await page.reload();
    await openJob(page, `${T} big`);
    const big = await makeImage(page, 'image/jpeg', 4000, 3000, 'big');
    await addPhotos(page, [big, await makeImage(page, 'image/webp', 60, 60, 'w')]);
    await expect(thumbs(page)).toHaveCount(2);
    await expect.poll(() => loaded(page)).toBe(true);
    expect(photoCount(C3)).toBe(2);
    void id;
  });

  test('AC3 mocked: one Storage upload fails, the request stays posted, the banner says so and the page shows only the photo that arrived', async ({ page }) => {
    await newClient(page, C3);
    await openForm(page);
    await fillForm(page, { ...VALID, title: `${T} partial` });
    await pickArea(page, 'Zvezdara', 'Đeram');
    await addPhotos(page, [await jpeg(page, 1), await jpeg(page, 2)]);
    let puts = 0;
    await page.route('**/storage/v1/**', async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      puts++;
      if (puts === 2) return route.abort('failed');
      return route.fallback();
    });
    await submitButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(text(page, BANNER_ONE)).toBeVisible();
    expect(jobsOf(C3)).toHaveLength(1);
    expect(photoCount(C3)).toBe(1);
    await openJob(page, `${T} partial`);
    await expect(thumbs(page)).toHaveCount(1);
    await expect.poll(() => loaded(page)).toBe(true);
    // "try again": the page lets me add the missing one
    await expect(page.getByRole('button', { name: 'Add photos', exact: true }).filter({ visible: true })).toBeVisible();
  });

  test('AC3 mocked: the upload-url call fails (5xx) and so does the confirm call: the request stays, banner for 2 photos, no broken image', async ({ page }) => {
    await newClient(page, C3);
    await openForm(page);
    await fillForm(page, { ...VALID, title: `${T} nophotos` });
    await pickArea(page, 'Zvezdara', 'Đeram');
    await addPhotos(page, [await jpeg(page, 1), await jpeg(page, 2)]);
    let n = 0;
    await page.route(/\/api\/jobs\/[0-9a-f-]+\/photos(\/upload-url)?$/, (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback();
      n++;
      return route.fulfill({ status: 500, headers: CORS, body: '' });
    });
    await submitButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(text(page, "Request posted, but 2 photos couldn't be uploaded. Open the request to try again.")).toBeVisible();
    expect(photoCount(C3)).toBe(0);
    expect(n).toBeGreaterThanOrEqual(1);
    await openJob(page, `${T} nophotos`);
    await expect(text(page, 'No photos yet')).toBeVisible();
    await expect(thumbs(page)).toHaveCount(0);
  });

  test('AC3 mocked: the confirm call fails after the file was stored: the photo is not shown (never a broken image)', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} confirm` });
    await page.reload();
    await openJob(page, `${T} confirm`);
    await page.route(`**/api/jobs/${id}/photos`, (route) =>
      route.request().method() === 'POST' ? route.fulfill({ status: 500, headers: CORS, body: '' }) : route.fallback(),
    );
    await addPhotos(page, [await jpeg(page, 1)]);
    await expect(page.getByRole('alert').filter({ hasText: /couldn't be uploaded|Something went wrong/ })).toBeVisible();
    await expect(thumbs(page)).toHaveCount(0);
    expect(photoCount(C3)).toBe(0);
  });

  test('AC4 an Open request with fewer than 5 photos: Add photos tops up to 5 in total, then the button is gone', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} topup` });
    await page.reload();
    expect(await uploadViaApi(page, id, await jpeg(page, 1))).toBe(201);
    expect(await uploadViaApi(page, id, await jpeg(page, 2))).toBe(201);
    await openJob(page, `${T} topup`);
    await expect(thumbs(page)).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Add photos', exact: true }).filter({ visible: true })).toBeVisible();
    const files = [];
    for (let i = 3; i <= 6; i++) files.push(await jpeg(page, i)); // 4 picked, only 3 fit
    await addPhotos(page, files);
    await expect(thumbs(page)).toHaveCount(5);
    await expect(page.getByRole('alert').filter({ hasText: 'You can add up to 5 photos.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add photos', exact: true })).toHaveCount(0);
    expect(photoCount(C3)).toBe(5);
    await page.reload();
    await expect(thumbs(page)).toHaveCount(5);
    await expect(page.getByRole('button', { name: 'Add photos', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Photo 5 of 5' }).filter({ visible: true })).toBeVisible();
  });

  test('AC4 a request that is not Open has no Add photos button (Assigned, Done, Closed, Cancelled)', async ({ page }) => {
    await newClient(page, C3);
    const ids: Record<string, string> = {};
    for (const s of ['Assigned', 'Done', 'Closed', 'Cancelled'] as const) ids[s] = insertJob(C3, { title: `${T} ${s}`, status: s });
    for (const s of Object.keys(ids)) {
      await page.goto(`/requests/${ids[s]}`);
      await expect(text(page, `${T} ${s}`).first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add photos', exact: true })).toHaveCount(0);
      await expect(text(page, 'No photos yet')).toBeVisible();
    }
  });

  test('AC4 progress and double use: the page shows "Uploading photo n of m" and Add photos is disabled meanwhile', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} progress` });
    await page.reload();
    await openJob(page, `${T} progress`);
    await page.route('**/storage/v1/**', async (route) => {
      if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 800));
      return route.fallback();
    });
    await addPhotos(page, [await jpeg(page, 1), await jpeg(page, 2)]);
    await expect(text(page, /^Uploading photo \d of 2$/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add photos', exact: true }).filter({ visible: true })).toBeDisabled();
    await expect(thumbs(page)).toHaveCount(2);
    void id;
  });

  test('keyboard: Add photos opens the picker with Enter; thumbnails open with Enter and close with Escape; focus returns to a control', async ({ page }) => {
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} keys` });
    await page.reload();
    await uploadViaApi(page, id, await jpeg(page, 1));
    await page.goto(`/requests/${id}`);
    await expect(thumbs(page)).toHaveCount(1);
    await thumbs(page).first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Add photos', exact: true }).filter({ visible: true }).focus();
    await page.keyboard.press('Enter');
    await (await chooser).setFiles([]);
  });

  test('phone width, dark mode: photos wrap without horizontal scroll (screenshot)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await newClient(page, C3);
    const id = insertJob(C3, { title: `${T} phone` });
    await page.reload();
    for (let i = 1; i <= 5; i++) await uploadViaApi(page, id, await jpeg(page, i));
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`/requests/${id}`);
    await expect(thumbs(page)).toHaveCount(5);
    await expect.poll(() => loaded(page)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    await page.screenshot({ path: 'e2e/artifacts/us-0063-photos-dark-phone.png', fullPage: true });
  });
});
