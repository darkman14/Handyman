import { test } from '@playwright/test';
import {
  ANA, JELENA, MARKO, MILAN, NIKOLA, PETAR, ERR, SENT, BEZANIJSKA, ctxFor, cleanup88, commentBox, expect, home, keysDeep, leftovers, mkJob, openClient, openWorker, pick, problem, rateHeading,
  ratingRows, readStars, restoreAverages, snapshotAverages, sql, starGroup, starRadio, status88, submit, submitBtn, txt, watchRating, type Avg, type Fixture, api, P88,
} from './e88-helpers';

test.setTimeout(240_000);

const jobs: Record<string, Fixture> = {};
const get = (k: string, o: Parameters<typeof mkJob>[1] = {}) => (jobs[k] ??= mkJob(`88 ${k}`, { rejected: [JELENA], ...o }));
let before: Avg;

test.describe('US-0088 client and worker rate each other', () => {
  test.beforeAll(() => {
    cleanup88();
    before = snapshotAverages();
  });
  test.afterAll(() => {
    cleanup88();
    restoreAverages(before);
    expect(leftovers()).toBe(0);
  });

  test('AC1 client: a Done job I have not rated shows "Rate Nikola", five stars none picked, "Comment (optional)" and "Submit rating"', async ({ page }) => {
    const f = get('form');
    await home(page, ANA);
    await openClient(page, f.id);
    await expect(rateHeading(page, 'Nikola')).toBeVisible();
    await expect(starGroup(page)).toHaveCount(1);
    await expect(readStars(page, 0)).toHaveCount(1);
    for (let n = 1; n <= 5; n++) await expect(starRadio(page, n)).toHaveAttribute('aria-checked', 'false');
    await expect(commentBox(page)).toBeVisible();
    await expect(submitBtn(page)).toBeVisible();
    await expect(txt(page, 'Finished')).toBeVisible();
    expect((await submitBtn(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await starRadio(page, 3).boundingBox())!.width).toBeGreaterThanOrEqual(44);
  });

  test('AC1 worker: the hired worker sees "Rate Ana" with the same form; a rejected bidder sees no form', async ({ browser }) => {
    const f = get('form');
    const w = await ctxFor(browser, NIKOLA);
    const r = await ctxFor(browser, JELENA);
    try {
      await openWorker(w.page, f);
      await expect(rateHeading(w.page, 'Ana')).toBeVisible();
      await expect(starGroup(w.page)).toHaveCount(1);
      await expect(commentBox(w.page)).toBeVisible();
      await expect(submitBtn(w.page)).toBeVisible();
      await openWorker(r.page, f);
      await expect(txt(r.page, 'Not selected')).toBeVisible();
      await expect(rateHeading(r.page, 'Ana')).toHaveCount(0);
      await expect(starGroup(r.page)).toHaveCount(0);
      await expect(submitBtn(r.page)).toHaveCount(0);
      await expect(txt(r.page, 'Your rating')).toHaveCount(0);
    } finally {
      await w.ctx.close();
      await r.ctx.close();
    }
  });

  test('AC1 right after "Mark work as finished" the client sees the form on the same page without leaving it', async ({ page }) => {
    const f = get('finC', { status: 'Assigned' });
    await home(page, ANA);
    await openClient(page, f.id);
    await expect(rateHeading(page, 'Nikola')).toHaveCount(0);
    await page.getByRole('button', { name: 'Mark work as finished', exact: true }).filter({ visible: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Mark as finished', exact: true }).click();
    await expect(rateHeading(page, 'Nikola')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/requests/${f.id}$`));
    await expect(submitBtn(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark work as finished', exact: true }).filter({ visible: true })).toHaveCount(0);
  });

  test('AC1 right after "Mark work as finished" the worker sees the form on the same page without leaving it', async ({ page }) => {
    const f = get('finW', { status: 'Assigned' });
    await home(page, NIKOLA);
    await openWorker(page, f);
    await expect(rateHeading(page, 'Ana')).toHaveCount(0);
    await page.getByRole('button', { name: 'Mark work as finished', exact: true }).filter({ visible: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Mark as finished', exact: true }).click();
    await expect(rateHeading(page, 'Ana')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/jobs/${f.id}$`));
    await expect(submitBtn(page)).toBeVisible();
  });

  test('AC1 star picker with the mouse: every star is a radio "N star(s)", the group label follows ("Rating N of 5"), the pick can be changed before submitting', async ({ page }) => {
    const f = get('mouse');
    await home(page, ANA);
    await openClient(page, f.id);
    for (const n of [4, 2, 5, 1]) {
      await starRadio(page, n).click();
      await expect(readStars(page, n)).toHaveCount(1);
      for (let i = 1; i <= 5; i++) await expect(starRadio(page, i)).toHaveAttribute('aria-checked', i === n ? 'true' : 'false');
    }
    await expect(starGroup(page)).toHaveAttribute('aria-label', 'Rating 1 of 5');
  });

  test('AC1 star picker with the keyboard only: Tab reaches the stars, arrows, Home and End move the pick, Enter picks the focused star', async ({ page }) => {
    const f = get('keys');
    await home(page, ANA);
    await openClient(page, f.id);
    await rateHeading(page, 'Nikola').click();
    await page.keyboard.press('Tab');
    await expect(starRadio(page, 1)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(readStars(page, 1)).toHaveCount(1);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(readStars(page, 3)).toHaveCount(1);
    await page.keyboard.press('ArrowLeft');
    await expect(readStars(page, 2)).toHaveCount(1);
    await page.keyboard.press('End');
    await expect(readStars(page, 5)).toHaveCount(1);
    await page.keyboard.press('ArrowRight');
    await expect(readStars(page, 5)).toHaveCount(1); // clamped
    await page.keyboard.press('Home');
    await expect(readStars(page, 1)).toHaveCount(1);
    await page.keyboard.press('ArrowLeft');
    await expect(readStars(page, 1)).toHaveCount(1); // clamped
    await starRadio(page, 4).focus();
    await page.keyboard.press('Enter');
    await expect(readStars(page, 4)).toHaveCount(1);
  });

  test('AC1 Space picks the focused star (radio) - BUG-0104', async ({ page }) => {
    const f = get('space');
    await home(page, ANA);
    await openClient(page, f.id);
    await starRadio(page, 2).focus();
    await page.keyboard.press('Space');
    await expect(readStars(page, 2)).toHaveCount(1);
  });

  test('AC1 a whole rating by keyboard: Tab to the stars, pick with arrows, Tab to the comment, Tab to Submit rating, Enter sends', async ({ page }) => {
    const f = get('kbAll');
    const calls = await watchRating(page);
    await home(page, ANA);
    await openClient(page, f.id);
    await rateHeading(page, 'Nikola').click();
    await page.keyboard.press('Tab');
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    await expect(readStars(page, 4)).toHaveCount(1);
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Tab');
      if (await commentBox(page).evaluate((el) => el === document.activeElement)) break;
    }
    await expect(commentBox(page)).toBeFocused();
    await page.keyboard.type('Keyboard only');
    await page.keyboard.press('Tab');
    await expect(submitBtn(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(txt(page, 'Keyboard only')).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0].body!)).toEqual({ stars: 4, comment: 'Keyboard only' });
  });

  test('AC4 no star picked: "Pick 1 to 5 stars" shows by the stars, nothing is sent; picking a star clears it', async ({ page }) => {
    const f = get('val');
    const calls = await watchRating(page);
    await home(page, ANA);
    await openClient(page, f.id);
    await commentBox(page).fill('A comment but no stars');
    await submitBtn(page).click();
    const msg = page.getByRole('alert').filter({ hasText: 'Pick 1 to 5 stars' }).filter({ visible: true });
    await expect(msg).toBeVisible();
    await expect(starGroup(page)).toHaveAttribute('aria-invalid', 'true');
    const g = await starGroup(page).boundingBox();
    const m = await msg.boundingBox();
    expect(Math.abs(m!.y - (g!.y + g!.height))).toBeLessThan(40); // right by the stars
    await page.waitForTimeout(500);
    expect(calls).toHaveLength(0);
    expect(ratingRows(f.id)).toHaveLength(0);
    await expect(commentBox(page)).toHaveValue('A comment but no stars');
    await starRadio(page, 3).click();
    await expect(msg).toHaveCount(0);
  });

  test('AC4 comment over 500 characters: "Keep the comment under 500 characters" shows by the comment, nothing is sent; exactly 500 is sent; spaces only counts as empty', async ({ page }) => {
    const f = get('long');
    const calls = await watchRating(page);
    await home(page, ANA);
    await openClient(page, f.id);
    await pick(page, 5, 'x'.repeat(501));
    await submitBtn(page).click();
    const msg = txt(page, 'Keep the comment under 500 characters');
    await expect(msg).toBeVisible();
    await page.waitForTimeout(500);
    expect(calls).toHaveLength(0);
    await expect(starRadio(page, 5)).toHaveAttribute('aria-checked', 'true'); // stars kept
    // 501 only after trimming: 500 letters padded with spaces is fine
    await commentBox(page).fill(`   ${'y'.repeat(500)}   `);
    await expect(msg).toHaveCount(0);
    const a = await submit(page);
    expect(a.status).toBe(200);
    expect(JSON.parse(calls[0].body!).comment).toBe('y'.repeat(500));
    expect(a.json.myRating.comment).toBe('y'.repeat(500));
  });

  test('AC4 a comment of only spaces counts as empty: it is sent as null and the page shows no comment', async ({ page }) => {
    const f = get('spaces');
    const calls = await watchRating(page);
    await home(page, ANA);
    await openClient(page, f.id);
    await pick(page, 3, '    ');
    const a = await submit(page);
    expect(a.status).toBe(200);
    expect(JSON.parse(calls[0].body!)).toEqual({ stars: 3, comment: null });
    expect(a.json.myRating).toEqual({ stars: 3, isAutomatic: false, comment: null });
    await expect(readStars(page, 3)).toBeVisible();
  });

  test('AC4 a comment that is short in characters but long in UTF-16 (300 emoji) is accepted, like the API accepts it', async ({ page }) => {
    const f = get('emoji300');
    const calls = await watchRating(page);
    await home(page, ANA);
    await openClient(page, f.id);
    await pick(page, 4, '👍'.repeat(300));
    await submitBtn(page).click();
    await expect(txt(page, 'Keep the comment under 500 characters')).toHaveCount(0);
    await expect(readStars(page, 4)).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(status88(f.id)).toBe('Done');
  });

  test('AC2 pick 4 stars and type a comment: POST { stars, comment } is sent once even on a double tap, the real API answers 200 with the job in the client shape and my rating', async ({ page }) => {
    const f = get('dbl');
    const calls = await watchRating(page);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route('**/api/jobs/*/rating', async (route) => {
      await gate; // keep the answer back so the second tap lands while submitting
      return route.fallback();
    });
    await home(page, ANA);
    await openClient(page, f.id);
    await pick(page, 4, 'Careful and tidy');
    const answer = page.waitForResponse((r) => r.url().endsWith('/rating') && r.request().method() === 'POST');
    await submitBtn(page).dblclick();
    await expect(commentBox(page)).toHaveAttribute('readonly', ''); // inputs locked while sending
    await expect(starRadio(page, 2)).toBeDisabled();
    release();
    const res = await answer;
    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('done');
    expect(json.myRating).toEqual({ stars: 4, comment: 'Careful and tidy', isAutomatic: false });
    expect(keysDeep(json)).not.toContain('otherRating');
    expect(Array.isArray(json.bids)).toBe(true); // client shape
    await expect(txt(page, 'Careful and tidy')).toBeVisible();
    await page.waitForTimeout(800);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0].body!)).toEqual({ stars: 4, comment: 'Careful and tidy' });
    expect(ratingRows(f.id)).toHaveLength(1);
  });

  test('AC2 worker: the answer is the worker shape (clientFirstName, myRating), one POST on a double tap', async ({ page }) => {
    const f = get('dblW');
    const calls = await watchRating(page);
    await home(page, NIKOLA);
    await openWorker(page, f);
    await pick(page, 5, 'Clear access, fair');
    const answer = page.waitForResponse((r) => r.url().endsWith('/rating') && r.request().method() === 'POST');
    await submitBtn(page).dblclick();
    const res = await answer;
    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(json.myRating).toEqual({ stars: 5, comment: 'Clear access, fair', isAutomatic: false });
    expect(json.clientFirstName).toBe('Ana');
    expect(json.status).toBe('done');
    await expect(txt(page, 'Clear access, fair')).toBeVisible();
    await page.waitForTimeout(800);
    expect(calls).toHaveLength(1);
    expect(ratingRows(f.id)).toHaveLength(1);
  });

  test('AC3 client: after sending, the form is replaced by "Your rating" with my stars and comment, "You\'ll see Nikola\'s rating once they have rated you too.", banner "Rating sent", status stays "Finished"; a reload keeps it without the form', async ({ page }) => {
    const f = get('own');
    await home(page, ANA);
    await openClient(page, f.id);
    await pick(page, 4, 'Came on time');
    await submit(page);
    await expect(page.getByRole('heading', { name: 'Your rating', exact: true }).filter({ visible: true })).toBeVisible();
    await expect(readStars(page, 4)).toBeVisible();
    await expect(txt(page, 'Came on time')).toBeVisible();
    await expect(txt(page, new RegExp(`^You'll see Nikola's rating once they have rated you too, or by [A-Z][a-z]{2} \\d{1,2}, \\d{4} at the latest\\.$`), false)).toBeVisible();
    await expect(txt(page, SENT)).toBeVisible();
    await expect(txt(page, 'Finished')).toBeVisible();
    await expect(txt(page, 'Closed')).toHaveCount(0);
    await expect(submitBtn(page)).toHaveCount(0);
    await expect(starGroup(page)).toHaveCount(0);
    await expect(commentBox(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Your rating', exact: true }).filter({ visible: true })).toBeVisible();
    await expect(readStars(page, 4)).toBeVisible();
    await expect(txt(page, 'Came on time')).toBeVisible();
    await expect(txt(page, new RegExp(`^You'll see Nikola's rating once they have rated you too, or by [A-Z][a-z]{2} \\d{1,2}, \\d{4} at the latest\\.$`), false)).toBeVisible();
    await expect(txt(page, 'Finished')).toBeVisible();
    await expect(submitBtn(page)).toHaveCount(0);
    await expect(rateHeading(page, 'Nikola')).toHaveCount(0);
    // the other side's page does not know yet (no hint on the form)
    await expect(txt(page, /has rated/i, false)).toHaveCount(0);
  });

  test('AC3 worker: same replacement, "You\'ll see Ana\'s rating once they have rated you too.", status "Finished", form gone after a reload and on My bids', async ({ page }) => {
    const f = get('ownW');
    await home(page, NIKOLA);
    await openWorker(page, f);
    await pick(page, 2, 'Door was locked');
    await submit(page);
    await expect(page.getByRole('heading', { name: 'Your rating', exact: true }).filter({ visible: true })).toBeVisible();
    await expect(readStars(page, 2)).toBeVisible();
    await expect(txt(page, 'Door was locked')).toBeVisible();
    await expect(txt(page, new RegExp(`^You'll see Ana's rating once they have rated you too, or by [A-Z][a-z]{2} \\d{1,2}, \\d{4} at the latest\\.$`), false)).toBeVisible();
    await expect(txt(page, SENT)).toBeVisible();
    await expect(submitBtn(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Your rating', exact: true }).filter({ visible: true })).toBeVisible();
    await expect(txt(page, new RegExp(`^You'll see Ana's rating once they have rated you too, or by [A-Z][a-z]{2} \\d{1,2}, \\d{4} at the latest\\.$`), false)).toBeVisible();
    await expect(starGroup(page)).toHaveCount(0);
    await expect(submitBtn(page)).toHaveCount(0);
  });

  test('AC5 409 already_rated from a second tab: the page reloads and shows my first rating, not the second one', async ({ browser }) => {
    const f = get('race');
    const a = await ctxFor(browser, ANA);
    try {
      const second = await a.ctx.newPage();
      await openClient(a.page, f.id);
      await openClient(second, f.id);
      await pick(second, 2, 'First rating');
      await submit(second);
      await expect(txt(second, 'First rating')).toBeVisible();
      // tab 1 still shows the form
      await expect(rateHeading(a.page, 'Nikola')).toBeVisible();
      await pick(a.page, 5, 'Second try');
      const res = await submit(a.page);
      expect(res.status).toBe(409);
      expect(res.json.code).toBe('already_rated');
      await expect(page2(a.page, 'First rating')).toBeVisible();
      await expect(readStars(a.page, 2)).toBeVisible();
      await expect(txt(a.page, 'Second try')).toHaveCount(0);
      await expect(submitBtn(a.page)).toHaveCount(0);
      await expect(txt(a.page, ERR)).toHaveCount(0);
      expect(ratingRows(f.id)).toHaveLength(1);
      expect(ratingRows(f.id)[0].stars).toBe(2);
    } finally {
      await a.ctx.close();
    }
  });

  test('AC5 a 500 and then a network failure show "Something went wrong. Try again." and keep my stars and comment; a retry succeeds', async ({ page }) => {
    const f = get('err');
    await home(page, ANA);
    await openClient(page, f.id);
    await pick(page, 3, 'Needs a retry');
    let mode: 'five' | 'net' | 'real' = 'five';
    let seen = 0;
    await page.route('**/api/jobs/*/rating', (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      seen++;
      if (mode === 'five') return problem(route, 500);
      if (mode === 'net') return route.abort('failed');
      return route.fallback();
    });
    await submitBtn(page).click();
    const alert = page.getByRole('alert').filter({ hasText: ERR }).filter({ visible: true });
    await expect(alert).toBeVisible();
    await expect(starRadio(page, 3)).toHaveAttribute('aria-checked', 'true');
    await expect(commentBox(page)).toHaveValue('Needs a retry');
    await expect(submitBtn(page)).toBeEnabled();
    expect(ratingRows(f.id)).toHaveLength(0);
    mode = 'net';
    await submitBtn(page).click();
    await expect.poll(() => seen).toBe(2);
    await expect(alert).toBeVisible();
    await expect(starRadio(page, 3)).toHaveAttribute('aria-checked', 'true');
    await expect(commentBox(page)).toHaveValue('Needs a retry');
    mode = 'real';
    await submitBtn(page).click();
    await expect(txt(page, 'Needs a retry')).toBeVisible();
    await expect(alert).toHaveCount(0);
    expect(ratingRows(f.id)).toHaveLength(1);
  });

  test('AC2 comment with emoji and line breaks is sent as typed and shown with its line breaks, also after a reload', async ({ page }) => {
    const f = get('emoji');
    const calls = await watchRating(page);
    await home(page, ANA);
    await openClient(page, f.id);
    await starRadio(page, 5).click();
    await commentBox(page).click();
    await page.keyboard.type('Great job 👍🏽');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second line: čćžšđ <b>tag</b> & "quotes"');
    await submit(page);
    expect(JSON.parse(calls[0].body!).comment).toBe('Great job 👍🏽\nSecond line: čćžšđ <b>tag</b> & "quotes"');
    const shown = page.getByText('Great job 👍🏽', { exact: false }).filter({ visible: true });
    await expect(shown).toBeVisible();
    const inner = await shown.evaluate((el) => (el as HTMLElement).innerText);
    expect(inner).toContain('Second line: čćžšđ <b>tag</b> & "quotes"');
    expect(inner).toMatch(/👍🏽\s*\n\s*Second line/);
    await page.reload();
    await expect(page.getByText('Great job 👍🏽', { exact: false }).filter({ visible: true })).toBeVisible();
    expect(ratingRows(f.id)[0].comment).toBe('Great job 👍🏽\nSecond line: čćžšđ <b>tag</b> & "quotes"');
  });

  test('AC1 phone width (390 px) and dark mode: form fully visible without sideways scrolling, targets at least 44 px, comment and stars readable', async ({ browser }) => {
    const f = get('dark');
    const d = await ctxFor(browser, ANA, { viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
    try {
      await openClient(d.page, f.id);
      await expect(rateHeading(d.page, 'Nikola')).toBeVisible();
      const overflow = await d.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      for (const n of [1, 5]) {
        const b = (await starRadio(d.page, n).boundingBox())!;
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(b.height).toBeGreaterThanOrEqual(44);
        expect(b.x + b.width).toBeLessThanOrEqual(390);
      }
      const sb = (await submitBtn(d.page).boundingBox())!;
      expect(sb.x + sb.width).toBeLessThanOrEqual(390);
      // text must not be dark on dark: the heading colour differs from the page background
      const [fg, bg] = await d.page.evaluate(() => {
        const h = [...document.querySelectorAll('[role=heading]')].find((e) => (e as HTMLElement).innerText === 'Rate Nikola') as HTMLElement;
        return [getComputedStyle(h).color, getComputedStyle(document.body).backgroundColor];
      });
      expect(fg).not.toBe(bg);
      await pick(d.page, 5, 'Dark mode comment');
      await d.page.screenshot({ path: 'e2e/artifacts/us-0088-dark-390.png', fullPage: true });
      await submit(d.page);
      await expect(txt(d.page, 'Dark mode comment')).toBeVisible();
      expect(await d.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    } finally {
      await d.ctx.close();
    }
  });

  test('AC1 desktop width (1280 px): the form sits near the top of the request page, above the problem description', async ({ browser }) => {
    const f = get('wide');
    const d = await ctxFor(browser, ANA, { viewport: { width: 1280, height: 800 } });
    try {
      await openClient(d.page, f.id);
      const h = (await rateHeading(d.page, 'Nikola').boundingBox())!;
      const p = (await d.page.getByRole('heading', { name: 'Problem', exact: true }).filter({ visible: true }).boundingBox().catch(() => null)) ?? { y: 9999 };
      expect(h.y).toBeLessThan(p.y);
      expect(h.y).toBeLessThan(500);
    } finally {
      await d.ctx.close();
    }
  });

  test('AC1 a long worker name does not break the heading or the layout at 390 px', async ({ browser }) => {
    const f = get('longName');
    sql(`update app.users set name = 'Aleksandrijanović-Petrovićevski Konstantin' where phone = '${NIKOLA}' returning id`);
    const d = await ctxFor(browser, ANA, { viewport: { width: 390, height: 800 } });
    try {
      await openClient(d.page, f.id);
      await expect(rateHeading(d.page, 'Aleksandrijanović-Petrovićevski')).toBeVisible();
      expect(await d.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    } finally {
      await d.ctx.close();
      sql(`update app.users set name = 'Nikola Đorđević' where phone = '${NIKOLA}' returning id`);
    }
  });

  test('AC1/AC3 a rejected bidder never sees a form, "Your rating" or any rating, on Done (and in the JSON)', async ({ browser }) => {
    const f = get('rej', { ratings: [{ by: 'client', stars: 3, comment: 'secret-client-note' }] });
    const r = await ctxFor(browser, JELENA);
    try {
      const got = r.page.waitForResponse((x) => x.url().endsWith(`/api/jobs/${f.id}`) && x.request().method() === 'GET');
      await openWorker(r.page, f);
      const body = await (await got).text();
      for (const k of ['myRating', 'otherRating', 'clientFirstName', 'secret-client-note']) expect(body).not.toContain(k);
      await expect(txt(r.page, 'Not selected')).toBeVisible();
      await expect(starGroup(r.page)).toHaveCount(0);
      await expect(txt(r.page, 'Your rating')).toHaveCount(0);
      await expect(txt(r.page, 'secret-client-note')).toHaveCount(0);
      const post = await api(r.page, 'POST', `/api/jobs/${f.id}/rating`, { stars: 5 });
      expect(post.status).toBe(404);
    } finally {
      await r.ctx.close();
    }
  });

  test('gate: Petar (client) and Marko (worker) owe a rating on their Done job; after each rates they post and bid again', async ({ browser }) => {
    const done = get('gate', { client: PETAR, hired: MARKO, rejected: [], trade: 'Electrical', areaId: BEZANIJSKA });
    const open = mkJob('88 gate open', { client: MILAN, status: 'Open', trade: 'Electrical', areaId: BEZANIJSKA });
    const body = (t: string) => ({
      tradeId: Number(sql(`select id from app.trades where name = 'Electrical'`)[0].id),
      title: `${P88} gate ${t}`,
      description: 'A valid description of a problem.',
      areaId: BEZANIJSKA,
      street: 'Jurija Gagarina',
      houseNumber: '1',
    });
    const bid = () => ({ arrivalWindowStart: new Date(Date.now() + 2 * 86_400_000).toISOString(), arrivalWindowEnd: new Date(Date.now() + 2 * 86_400_000 + 7_200_000).toISOString(), diagnosticFee: 100, hourlyRate: 200, note: null });
    const c = await ctxFor(browser, PETAR);
    const w = await ctxFor(browser, MARKO);
    try {
      // gated on both sides
      let r = await api(c.page, 'POST', '/api/jobs', body('blocked'));
      expect([r.status, r.body.code]).toEqual([409, 'rating_pending']);
      r = await api(w.page, 'POST', `/api/jobs/${open.id}/bids`, bid());
      expect([r.status, r.body.code]).toEqual([409, 'rating_pending']);
      // the client rates in the app: only the client is free
      await openClient(c.page, done.id);
      await pick(c.page, 5, 'Gate test');
      await submit(c.page);
      await expect(txt(c.page, SENT)).toBeVisible();
      r = await api(w.page, 'POST', `/api/jobs/${open.id}/bids`, bid());
      expect(r.body.code).toBe('rating_pending'); // the worker has not rated, no leak of the other side
      r = await api(c.page, 'POST', '/api/jobs', body('allowed'));
      expect(r.status).toBe(201);
      // the worker rates in the app (closes the job) and can bid on the page
      await openWorker(w.page, done);
      await pick(w.page, 4);
      const closed = await submit(w.page);
      expect(closed.json.status).toBe('closed');
      await w.page.goto(`/jobs/${open.id}`);
      await w.page.getByRole('button', { name: 'Send bid', exact: true }).filter({ visible: true }).click();
      await expect(w.page).toHaveURL(/\/bid$/);
      r = await api(w.page, 'POST', `/api/jobs/${open.id}/bids`, bid());
      expect(r.status).toBe(201);
    } finally {
      await c.ctx.close();
      await w.ctx.close();
    }
  });
});

const page2 = (p: import('@playwright/test').Page, t: string) => p.getByText(t, { exact: true }).filter({ visible: true });
