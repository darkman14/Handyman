import { test, type Page } from '@playwright/test';
import { api } from './e04-helpers';
import {
  ANA, MARKO, TITLE, bidCount, bidRows, cleanup5, expect, failWith, field, fillBid, home, insertJob5, localParts, openBidForm, openRow, sectionHeading, sendButton, validBid,
} from './e05-helpers';

test.setTimeout(150_000);
test.use({ locale: 'en-GB' });
test.describe.configure({ mode: 'serial' });

const T = `${TITLE} 0072`;
const ADDRESS_BITS = ['Ring twice', 'houseNumber', 'entrance', 'floor', 'apartment', 'addressNote', 'phone', '+3816', '"15"', '"12"'];
const hhmm = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const shortDate = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const local = (daysAhead: number, h: number, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(h, m, 0, 0);
  return d;
};
const myBidsSection = (page: Page, title: string) => page.getByText(new RegExp(`^#\\d+ ${title}$`)).filter({ visible: true });

const jobs: Record<string, { id: string; number: number }> = {};

test.describe('US-0072 worker sends a bid', () => {
  test.beforeAll(() => {
    cleanup5();
    for (const k of ['form', 'send', 'api', 'invalid', 'overnight', 'keyboard']) jobs[k] = insertJob5({ title: `${T} ${k}` });
  });
  test.afterAll(() => cleanup5());

  test('AC1 the form shows the job summary and the From/To date and time fields; To date follows From date until changed by hand', async ({ page }) => {
    await home(page, MARKO);
    await openBidForm(page, `${T} form`);
    await expect(page.getByRole('heading', { name: `#${jobs.form.number} ${T} form` })).toBeVisible();
    await expect(page.getByText('The switch in the hall sparks when used.').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Electrical · Bežanijska kosa, Novi Beograd').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Jurija Gagarina').filter({ visible: true })).toBeVisible();
    for (const n of ['From date', 'From time', 'To date', 'To time', 'Diagnostic fee (RSD)', 'Hourly rate (RSD)', 'Note (optional)']) {
      await expect(field(page, n)).toBeVisible();
    }
    await expect(sendButton(page)).toBeVisible();
    // house number, entrance, apartment and the note are never on the form
    await expect(page.getByText('Ring twice')).toHaveCount(0);
    const d1 = localParts(1, 10).date;
    const d2 = localParts(2, 10).date;
    const d3 = localParts(3, 10).date;
    await field(page, 'From date').fill(d1);
    await expect(field(page, 'To date')).toHaveValue(d1);
    await field(page, 'From date').fill(d2);
    await expect(field(page, 'To date')).toHaveValue(d2);
    await field(page, 'To date').fill(d3);
    await field(page, 'From date').fill(d1);
    await expect(field(page, 'To date')).toHaveValue(d3); // changed by hand: not overwritten
  });

  test('AC2 a valid bid sends UTC instants, answers 201, returns home with "Bid sent"; the job leaves Open jobs and tops My bids', async ({ page }) => {
    let sentBody: Record<string, unknown> = {};
    await page.route('**/api/jobs/*/bids', (route) => {
      if (route.request().method() === 'POST') sentBody = JSON.parse(route.request().postData() ?? '{}');
      return route.fallback();
    });
    await home(page, MARKO);
    await openBidForm(page, `${T} send`);
    await fillBid(page, validBid());
    const post = page.waitForResponse((r) => r.url().includes(`/api/jobs/${jobs.send.id}/bids`) && r.request().method() === 'POST');
    await sendButton(page).click();
    const res = await post;
    expect(res.status()).toBe(201);
    const sent = sentBody;
    expect(sent.arrivalWindowStart).toBe(local(1, 10).toISOString());
    expect(sent.arrivalWindowEnd).toBe(local(1, 12).toISOString());
    expect(sent).toMatchObject({ diagnosticFee: 1500, hourlyRate: 2500, note: 'I bring spare switches' });
    const body = await res.json();
    expect(body).toMatchObject({ status: 'active', jobTitle: `${T} send`, diagnosticFee: 1500, hourlyRate: 2500, note: 'I bring spare switches', jobStatus: 'open' });
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByText('Bid sent', { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(openRow(page, `${T} send`)).toHaveCount(0);
    await expect(sectionHeading(page, 'My bids')).toBeVisible();
    await expect(myBidsSection(page, `${T} send`)).toBeVisible();
    await expect(page.getByText(`Arrives ${shortDate(local(1, 10))}, 10:00–12:00`).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('Diagnostic 1,500 RSD · 2,500 RSD/h').filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('Waiting for the client').filter({ visible: true }).first()).toBeVisible();
    expect(bidCount(jobs.send.id)).toBe(1);
    await page.reload();
    await expect(page.getByText('Bid sent', { exact: true })).toHaveCount(0); // one-shot banner
  });

  test('AC3 the client sees "1 bid" in My requests and Marko on the request page without a phone', async ({ page }) => {
    await home(page, ANA);
    const row = page.getByRole('button', { name: new RegExp(`^#${jobs.send.number} ${T} send\\. Open\\. 1 bid$`) }).filter({ visible: true });
    await expect(row).toBeVisible();
    await row.click();
    await expect(page).toHaveURL(/\/requests\//);
    const text = page.locator('body');
    await expect(page.getByText('Marko Jovanović').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('I bring spare switches').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Diagnostic fee 1,500 RSD').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Hourly rate 2,500 RSD').filter({ visible: true })).toBeVisible();
    await expect(page.getByText(`Arrives ${shortDate(local(1, 10))}, 10:00–12:00`).filter({ visible: true })).toBeVisible();
    const content = await text.innerText();
    expect(content).not.toMatch(/\+?381\s?60\s?000\s?0?101|600000101/);
  });

  test('AC4 the raw 201 answer has no house number, entrance, floor, apartment, address note or phone', async ({ page }) => {
    await home(page, MARKO);
    const start = local(1, 14);
    const res = await api(page, 'POST', `/api/jobs/${jobs.api.id}/bids`, {
      arrivalWindowStart: start.toISOString(), arrivalWindowEnd: local(1, 16).toISOString(), diagnosticFee: 0, hourlyRate: 1, note: 'č ć đ š ž 🔧',
    });
    expect(res.status).toBe(201);
    for (const bad of ADDRESS_BITS) expect(res.text.toLowerCase(), bad).not.toContain(bad.toLowerCase());
    expect(res.body.jobStreet).toBe('Jurija Gagarina');
    expect(res.body.note).toBe('č ć đ š ž 🔧');
    expect(String(bidRows(jobs.api.id)[0].diagnostic_fee)).toBe('0');
  });

  test('AC5 empty and invalid fields show a message next to the field, send nothing and keep what was typed; a server 400 maps to the fields', async ({ page }) => {
    let posts = 0;
    let mock: ((route: import('@playwright/test').Route) => Promise<void>) | null = null;
    await page.route('**/api/jobs/*/bids', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      posts++;
      return mock ? mock(route) : route.fallback();
    });
    await home(page, MARKO);
    await openBidForm(page, `${T} invalid`);
    await sendButton(page).click();
    for (const m of ['Pick a start date', 'Pick an end date', 'Enter the diagnostic fee', 'Enter the hourly rate']) {
      await expect(page.getByText(m).filter({ visible: true })).toBeVisible();
    }
    // a date without a time
    await fillBid(page, { fromDate: localParts(1, 10).date });
    await sendButton(page).click();
    await expect(page.getByText('Pick a start time').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Pick an end time').filter({ visible: true })).toBeVisible();
    // 23:00 to 01:00 on the same date: refused
    const day = localParts(1, 10).date;
    await fillBid(page, { fromDate: day, fromTime: '23:00', toDate: day, toTime: '01:00', fee: 'abc', rate: '2500', note: 'keep me' });
    await sendButton(page).click();
    await expect(page.getByText('The end must be after the start').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Enter an amount from 0 to 100,000').filter({ visible: true })).toBeVisible();
    await fillBid(page, { fee: '1500.5' });
    await sendButton(page).click();
    await expect(page.getByText('Enter an amount from 0 to 100,000').filter({ visible: true })).toBeVisible();
    expect(posts).toBe(0);
    await expect(field(page, 'Note (optional)')).toHaveValue('keep me');
    await expect(field(page, 'Hourly rate (RSD)')).toHaveValue('2500');
    // a valid form, but the server answers 400 naming fields
    await fillBid(page, validBid({ fee: '1500', note: 'keep me' }));
    mock = (route) =>
      route.fulfill({
        status: 400,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/problem+json',
        body: JSON.stringify({ status: 400, code: 'validation_failed', errors: { arrivalWindowEnd: ['bad'], hourlyRate: ['bad'] } }),
      });
    await sendButton(page).click();
    await expect(page.getByText('Check the end time').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Enter an amount from 1 to 100,000').filter({ visible: true })).toBeVisible();
    await expect(field(page, 'Note (optional)')).toHaveValue('keep me');
    await expect(field(page, 'Diagnostic fee (RSD)')).toHaveValue('1500');
    expect(posts).toBe(1);
    // a 500 shows the generic error near the button, values kept
    mock = (route) => failWith(route, 500);
    await sendButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Something went wrong. Try again.' }).filter({ visible: true })).toBeVisible();
    await expect(field(page, 'Note (optional)')).toHaveValue('keep me');
    expect(bidCount(jobs.invalid.id)).toBe(0);
  });

  test('phone width and dark mode: the form fits, the first invalid field gets focus, and Enter in a field sends the bid', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'en-GB' });
    const page = await ctx.newPage();
    await home(page, MARKO);
    await openBidForm(page, `${T} keyboard`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    await sendButton(page).click();
    await expect(field(page, 'From date')).toBeFocused();
    await fillBid(page, validBid());
    await field(page, 'Hourly rate (RSD)').press('Enter');
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByText('Bid sent', { exact: true }).filter({ visible: true })).toBeVisible();
    expect(bidCount(jobs.keyboard.id)).toBe(1);
    await ctx.close();
  });

  test('opening the bid route directly (reload) shows the bid form again without an error page', async ({ page }) => {
    await home(page, MARKO);
    await openBidForm(page, `${T} form`);
    await page.reload();
    await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+\/bid$/);
    await expect(page.getByRole('heading', { name: 'Send a bid' })).toBeVisible();
    await page.goto(`/jobs/${jobs.form.id}/bid`);
    await expect(page.getByRole('heading', { name: 'Send a bid' })).toBeVisible();
    await expect(page.getByText(/Page not found|Something went wrong/i)).toHaveCount(0);
  });

  test('AC6 23:00 today to 01:00 tomorrow is accepted (2 hours, UTC end on the next day) and My bids shows both dates', async ({ page }) => {
    await home(page, MARKO);
    await openBidForm(page, `${T} overnight`);
    // the next 23:00 that is still in the future (the form refuses a start in the past)
    const d = new Date().getHours() >= 22 ? 1 : 0;
    const today = localParts(d, 23).date;
    const tomorrow = localParts(d + 1, 1).date;
    await fillBid(page, { fromDate: today, fromTime: '23:00', toDate: tomorrow, toTime: '01:00', fee: '1000', rate: '2000' });
    const post = page.waitForResponse((r) => r.url().includes(`/api/jobs/${jobs.overnight.id}/bids`) && r.request().method() === 'POST');
    await sendButton(page).click();
    const res = await post;
    expect(res.status()).toBe(201);
    const b = await res.json();
    expect((new Date(b.arrivalWindowEnd).getTime() - new Date(b.arrivalWindowStart).getTime()) / 3_600_000).toBe(2);
    await expect(page).toHaveURL(/\/home$/);
    const label = `Arrives ${shortDate(local(d, 23))}, 23:00 to ${shortDate(local(d + 1, 1))}, 01:00`;
    await expect(page.getByText(label).filter({ visible: true })).toBeVisible();
  });
});
