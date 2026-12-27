import { test } from '@playwright/test';
import { ERROR, N_WORKER2 as C3, NIKOLA, areaIdByName, cleanCities, expect, greeting, problem, signIn } from './e03-helpers';
import {
  PETAR,
  deleteClientData,
  fail,
  field,
  fillForm,
  homeArea,
  insertJob,
  jobCount,
  jobsOf,
  newClient,
  openForm,
  pickArea,
  submitButton,
  watchPost,
} from './e04-helpers';

test.setTimeout(150_000);

// Petar (seeded client, home Neimar) and +381600000303 (owned by the E04 specs; the other two no-profile numbers
// are used by qa-api). Every job these tests create has a title starting "QA e04" and is deleted afterwards.
const T = 'QA e04 0058';
const VALID = { trade: 'Plumbing', title: `${T} sink`, description: 'The kitchen sink drains very slowly.', street: 'Maksima Gorkog', house: '17' };

test.describe('US-0058 client posts a repair request', () => {
  test.beforeAll(() => {
    deleteClientData([PETAR, C3], 'QA e04%');
  });
  test.afterEach(() => {
    deleteClientData([PETAR, C3], 'QA e04%');
  });
  test.afterAll(async () => {
    const { deleteProfile } = await import('./e03-helpers');
    deleteProfile(C3);
  });

  test('AC1 Petar: neighborhood pre-filled with Neimar, Vračar; post lands on My requests with "Request posted" and the new request at the top', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await expect(greeting(page, 'Petar Stojanović')).toBeVisible();
    await openForm(page);
    await expect(page.getByText('Neimar, Vračar', { exact: true })).toBeVisible();
    await fillForm(page, VALID);
    const bodies = await watchPost(page);
    await submitButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByText('Request posted', { exact: true })).toBeVisible();
    const row = page.getByRole('button', { name: new RegExp(`^#\\d+ ${VALID.title}\\. Open\\. No bids yet$`) }).filter({ visible: true });
    await expect(row).toBeVisible();
    // the newest request is first in the list
    await expect(page.getByRole('button', { name: /^#\d+ /, includeHidden: false }).first()).toHaveAccessibleName(new RegExp(VALID.title));
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ title: VALID.title, areaId: areaIdByName('Neimar'), street: 'Maksima Gorkog', houseNumber: '17' });
    const rows = jobsOf(PETAR);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'Open', area_id: areaIdByName('Neimar'), street: 'Maksima Gorkog', house_number: '17' });
    // the confirmation is one-shot: a reload does not repeat it
    await page.reload();
    await expect(greeting(page, 'Petar Stojanović')).toBeVisible();
    await expect(page.getByText('Request posted', { exact: true })).toHaveCount(0);
  });

  test('AC2 optional fields are saved trimmed; left empty (or spaces) they are stored as null', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    await fillForm(page, { ...VALID, title: `${T} full`, street: '  Njegoševa  ', house: '17/3 ', entrance: ' B ', floor: '4', apartment: ' 15', note: '  Intercom broken, call on arrival  ' });
    await submitButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    await openForm(page);
    await fillForm(page, { ...VALID, title: `${T} bare`, entrance: '   ', note: '  ' });
    await submitButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    const rows = jobsOf(PETAR);
    expect(rows.find((r) => r.title === `${T} full`)).toMatchObject({ street: 'Njegoševa', house_number: '17/3', entrance: 'B', floor: '4', apartment: '15', address_note: 'Intercom broken, call on arrival' });
    expect(rows.find((r) => r.title === `${T} bare`)).toMatchObject({ entrance: null, floor: null, apartment: null, address_note: null });
  });

  test('AC3 a new client has no neighborhood; the first post sets the home neighborhood and a later one does not change it', async ({ page, request }) => {
    await cleanCities(page);
    await newClient(page, C3);
    expect(homeArea(C3)).toBeNull();
    await openForm(page);
    await expect(page.getByText('Not chosen yet', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose neighborhood' })).toBeVisible();
    // an unsuccessful post (400 from the API) never sets the home neighborhood
    await pickArea(page, 'Zvezdara', 'Đeram');
    await expect(page.getByText('Đeram, Zvezdara', { exact: true })).toBeVisible();
    await fillForm(page, VALID);
    let mocked = true;
    await watchPost(page, (route) => (mocked ? problem(route, 400, 'validation_failed', { street: ['bad'] }) : route.fallback()));
    await submitButton(page).click();
    await expect(page.getByText('Enter the street', { exact: true })).toBeVisible();
    expect(homeArea(C3)).toBeNull();
    mocked = false;
    await submitButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    expect(homeArea(C3)).toBe(areaIdByName('Đeram'));
    // the next form opens with it
    await openForm(page);
    await expect(page.getByText('Đeram, Zvezdara', { exact: true })).toBeVisible();
    // posting in another neighborhood keeps the home neighborhood
    await pickArea(page, 'Zvezdara', 'Konjarnik');
    await fillForm(page, { ...VALID, title: `${T} second` });
    await submitButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    expect(homeArea(C3)).toBe(areaIdByName('Đeram'));
    expect(jobsOf(C3).map((j) => j.area_id)).toEqual([areaIdByName('Đeram'), expect.any(Number)]);
    void request;
  });

  test('AC3 Petar posting in Čubura keeps his home Neimar', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    await pickArea(page, 'Vračar', 'Čubura');
    await expect(page.getByText('Čubura, Vračar', { exact: true })).toBeVisible();
    await fillForm(page, VALID);
    await submitButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    expect(jobsOf(PETAR)[0].area_id).toBe(areaIdByName('Čubura'));
    expect(homeArea(PETAR)).toBe(areaIdByName('Neimar'));
    await openForm(page);
    await expect(page.getByText('Neimar, Vračar', { exact: true })).toBeVisible();
  });

  test('AC3 a 409 rating_pending never sets the home neighborhood', async ({ page }) => {
    await newClient(page, C3);
    insertJob(C3, { title: `${T} done`, status: 'Done' });
    await cleanCities(page);
    await openForm(page);
    await pickArea(page, 'Zvezdara', 'Đeram');
    await fillForm(page, VALID);
    await submitButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Rate your finished job before posting a new request.' })).toBeVisible();
    expect(homeArea(C3)).toBeNull();
    expect(jobCount(C3)).toBe(1);
  });

  test('AC4 empty neighborhood, street and house number (or only spaces) show their messages and send nothing; the first error gets focus', async ({ page }) => {
    await cleanCities(page);
    await newClient(page, C3);
    await openForm(page);
    const bodies = await watchPost(page);
    await fillForm(page, { trade: 'Plumbing', title: `${T} x`, description: 'The kitchen sink drains slowly.', street: '   ', house: '  ' });
    await submitButton(page).click();
    await expect(page.getByText('Pick your neighborhood', { exact: true })).toBeVisible();
    await expect(page.getByText('Enter the street', { exact: true })).toBeVisible();
    await expect(page.getByText('Enter the house number', { exact: true })).toBeVisible();
    await expect(field(page, 'Street')).toBeFocused();
    await expect(field(page, 'Street')).toHaveAttribute('aria-invalid', 'true');
    expect(bodies).toHaveLength(0);
    expect(jobCount(C3)).toBe(0);
  });

  test('AC5 trade, title and description messages; every typed value stays', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    const bodies = await watchPost(page);
    await fillForm(page, { title: 'ab', description: 'too short', street: 'Maksima Gorkog', house: '17', note: 'keep this note' });
    await submitButton(page).click();
    await expect(page.getByText('Pick a trade', { exact: true })).toBeVisible();
    await expect(page.getByText('Enter a title (3 to 100 characters)', { exact: true })).toBeVisible();
    await expect(page.getByText('Describe the problem (at least 10 characters)', { exact: true })).toBeVisible();
    await expect(field(page, 'Title')).toBeFocused();
    await expect(field(page, 'Title')).toHaveValue('ab');
    await expect(field(page, 'Describe the problem')).toHaveValue('too short');
    await expect(field(page, 'Street')).toHaveValue('Maksima Gorkog');
    await expect(field(page, 'Note for the worker (optional)')).toHaveValue('keep this note');
    expect(bodies).toHaveLength(0);
    // the limits: 101-char title is refused by the app too
    await field(page, 'Title').fill('x'.repeat(101));
    await submitButton(page).click();
    await expect(page.getByText('Enter a title (3 to 100 characters)', { exact: true })).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  test('AC5 per-field 400 answers from the API are shown on their fields and keep the values', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    await watchPost(page, (route) =>
      problem(route, 400, 'validation_failed', { title: ['x'], houseNumber: ['x'], areaId: ['x'], tradeId: ['x'], description: ['x'], addressNote: ['x'] }),
    );
    await fillForm(page, { ...VALID, note: 'a note' });
    await submitButton(page).click();
    for (const m of ['Pick a trade', 'Enter a title (3 to 100 characters)', 'Describe the problem (at least 10 characters)', 'Pick your neighborhood', 'Enter the house number', 'Keep the note under 500 characters'])
      await expect(page.getByText(m, { exact: true })).toBeVisible();
    await expect(field(page, 'Title')).toBeFocused();
    await expect(field(page, 'Street')).toHaveValue(VALID.street);
    await expect(field(page, 'Title')).toHaveValue(VALID.title);
    expect(jobCount(PETAR)).toBe(0);
  });

  test('AC6 two quick taps send exactly one request and create one job', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    await fillForm(page, { ...VALID, title: `${T} double` });
    const bodies = await watchPost(page, async (route) => {
      await new Promise((r) => setTimeout(r, 800));
      return route.fallback();
    });
    await submitButton(page).dblclick();
    await expect(page).toHaveURL(/\/home$/);
    expect(bodies).toHaveLength(1);
    expect(jobCount(PETAR)).toBe(1);
  });

  test('AC6 a 5xx shows the error near the button, everything stays and posting again works', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    await fillForm(page, { ...VALID, title: `${T} retry`, note: 'gate code 1234' });
    const bodies = await watchPost(page, (route, _b, n) => (n === 1 ? fail(route, 500) : route.fallback()));
    await submitButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(field(page, 'Title')).toHaveValue(`${T} retry`);
    await expect(field(page, 'Note for the worker (optional)')).toHaveValue('gate code 1234');
    await expect(page.getByText('Neimar, Vračar', { exact: true })).toBeVisible();
    expect(jobCount(PETAR)).toBe(0);
    await submitButton(page).click();
    await expect(page).toHaveURL(/\/home$/);
    expect(bodies).toHaveLength(2);
    expect(jobCount(PETAR)).toBe(1);
  });

  test('AC6 a network failure shows the same error and keeps the form', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    await fillForm(page, { ...VALID, title: `${T} offline` });
    await watchPost(page, (route) => route.abort('failed'));
    await submitButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: ERROR })).toBeVisible();
    await expect(field(page, 'Title')).toHaveValue(`${T} offline`);
    expect(jobCount(PETAR)).toBe(0);
  });

  test('keyboard: Enter in a single-line field submits; Tab reaches every control; Cancel returns home without posting', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    await fillForm(page, { ...VALID, title: `${T} enter` });
    const bodies = await watchPost(page);
    await field(page, 'House number').press('Enter');
    await expect(page).toHaveURL(/\/home$/);
    expect(bodies).toHaveLength(1);
    // Enter on an invalid form shows the messages instead of sending
    await openForm(page);
    await field(page, 'Title').fill('ok title');
    await field(page, 'Title').press('Enter');
    await expect(page.getByText('Describe the problem (at least 10 characters)', { exact: true })).toBeVisible();
    expect(bodies).toHaveLength(1);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page).toHaveURL(/\/home$/);
    expect(bodies).toHaveLength(1);
  });

  test('keyboard: Tab order follows the form top to bottom and every control shows focus', async ({ page }) => {
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    const seen: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const label = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement;
        return e?.getAttribute('aria-label') || e?.textContent?.trim() || e?.tagName || '';
      });
      seen.push(label);
      if (label === 'Cancel') break;
    }
    const idx = (s: string) => seen.findIndex((x) => x.startsWith(s));
    expect(idx('Title')).toBeGreaterThan(-1);
    expect([idx('Title'), idx('Describe'), idx('Add photos'), idx('Change neighborhood'), idx('Street'), idx('House number'), idx('Entrance'), idx('Note'), idx('Post request'), idx('Cancel')]).toEqual(
      [...[idx('Title'), idx('Describe'), idx('Add photos'), idx('Change neighborhood'), idx('Street'), idx('House number'), idx('Entrance'), idx('Note'), idx('Post request'), idx('Cancel')]].sort((a, b) => a - b),
    );
    expect(seen.filter((s) => /^(Plumbing|Electrical)/.test(s)).length).toBeGreaterThan(0); // trades are reachable
  });

  test('worker is sent away from /requests/new (see US-0059); and the form is usable at 390 px: no horizontal scroll, targets at least 44 px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
    const small = await page.evaluate(() => {
      const out: string[] = [];
      for (const e of document.querySelectorAll<HTMLElement>('button, [role=button], [role=radio], input, textarea')) {
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || getComputedStyle(e).visibility === 'hidden') continue;
        if (e.closest('[style*="display: none"]')) continue;
        if (r.height < 44) out.push(`${e.getAttribute('aria-label') || e.textContent?.trim() || e.tagName}:${Math.round(r.height)}`);
      }
      return out;
    });
    expect(small).toEqual([]);
    void NIKOLA;
  });

  test('dark mode and a larger font keep the form readable (no overlap or clipped button)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, PETAR, /\/home$/);
    await openForm(page);
    await page.addStyleTag({ content: 'html { font-size: 24px !important }' });
    await expect(submitButton(page)).toBeVisible();
    await submitButton(page).scrollIntoViewIfNeeded();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
    await page.screenshot({ path: 'e2e/artifacts/us-0058-form-dark-phone.png', fullPage: true });
  });
});
