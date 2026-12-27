import { test, type Page } from '@playwright/test';
import {
  ANA, JELENA, MARKO, NIKOLA, T6, bid6, bidStatuses, cleanup6, confirmHire, dialog, expect, field, fillBid, hireButton, home, insertJob5, job6, jobRow, localParts, openRequest, sendButton,
  text, userContext, validBid, type J6,
} from './e06-helpers';

test.setTimeout(240_000);

const P = '0079';
const jobs: Record<string, J6> = {};
const bids: Record<string, Record<string, string>> = {};
const withdrawButton = (page: Page, n: number, title: string) => page.getByRole('button', { name: `Withdraw bid, #${n} ${title}`, exact: true }).filter({ visible: true });

test.describe('US-0079 one outcome wins when a hire races another action (as the app shows it)', () => {
  test.beforeAll(() => {
    cleanup6(P);
    const mk = (k: string, o: Parameters<typeof job6>[1] = {}) => (jobs[k] = job6(`${P} ${k}`, o));
    for (const k of ['two', 'same', 'wd1', 'wd2', 'nik']) {
      mk(k);
      bids[k] = { jelena: bid6(jobs[k].id, JELENA, { minutesAgo: 5 }), nikola: bid6(jobs[k].id, NIKOLA, { minutesAgo: 6 }) };
    }
    jobs.bid = insertJob5({ title: `${T6} ${P} bid`, trade: 'Electrical' }); // Marko matches it
    bids.bid = { nikola: bid6(jobs.bid.id, NIKOLA, { minutesAgo: 6 }) };
  });
  test.afterAll(() => cleanup6(P));

  test('AC1 two tabs hire different workers: one wins, the other sees "This request is no longer open." and the winner\'s state; one accepted bid, one rejected', async ({ browser }) => {
    const a = await userContext(browser, ANA);
    const b = await userContext(browser, ANA);
    try {
      await openRequest(a.page, jobs.two.id);
      await openRequest(b.page, jobs.two.id);
      await hireButton(a.page, 'Jelena').click();
      await hireButton(b.page, 'Nikola').click();
      await expect(dialog(b.page, 'Nikola')).toBeVisible();
      await confirmHire(a.page).click();
      await expect(text(a.page, 'You hired Jelena.')).toBeVisible();
      await confirmHire(b.page).click();
      await expect(text(b.page, 'This request is no longer open.')).toBeVisible();
      await expect(text(b.page, 'Worker hired')).toBeVisible();
      await expect(text(b.page, 'Hired')).toHaveCount(1);
      await expect(b.page.getByRole('button', { name: /^Hire / }).filter({ visible: true })).toHaveCount(0);
      const st = bidStatuses(jobs.two.id);
      expect(Object.values(st).sort()).toEqual(['Accepted', 'Rejected']);
      expect(jobRow(jobs.two.id).accepted_bid_id).toBe(bids.two.jelena);
    } finally {
      await a.ctx.close();
      await b.ctx.close();
    }
  });

  test('AC2 the same bid hired from two tabs: one succeeds, the second sees "This request is no longer open." (no error page)', async ({ browser }) => {
    const a = await userContext(browser, ANA);
    const b = await userContext(browser, ANA);
    try {
      await openRequest(a.page, jobs.same.id);
      await openRequest(b.page, jobs.same.id);
      await hireButton(a.page, 'Jelena').click();
      await hireButton(b.page, 'Jelena').click();
      const bodies: number[] = [];
      for (const p of [a.page, b.page]) p.on('response', (r) => r.url().endsWith(`/hire`) && bodies.push(r.status()));
      await Promise.all([confirmHire(a.page).click(), confirmHire(b.page).click()]);
      await expect.poll(() => bodies.length).toBe(2);
      expect(bodies.sort()).toEqual([200, 409]);
      const loser = bodies.includes(409);
      expect(loser).toBe(true);
      const msgs = [a.page, b.page].map((p) => p.getByText('This request is no longer open.', { exact: true }).filter({ visible: true }));
      expect((await msgs[0].count()) + (await msgs[1].count())).toBe(1);
      expect(Object.values(bidStatuses(jobs.same.id)).sort()).toEqual(['Accepted', 'Rejected']);
    } finally {
      await a.ctx.close();
      await b.ctx.close();
    }
  });

  test('AC3 a matched worker sends a bid while the client hires: the bid form says "This job is no longer open." and no bid is left active', async ({ browser }) => {
    const marko = await userContext(browser, MARKO);
    const ana = await userContext(browser, ANA);
    try {
      await marko.page.goto(`/jobs/${jobs.bid.id}/bid`);
      await expect(marko.page.getByRole('heading', { name: 'Send a bid' })).toBeVisible();
      const t = localParts(1, 10).date;
      await fillBid(marko.page, validBid({ fromDate: t, toDate: t }));
      await openRequest(ana.page, jobs.bid.id);
      await hireButton(ana.page, 'Nikola').click();
      await confirmHire(ana.page).click();
      await expect(text(ana.page, 'You hired Nikola.')).toBeVisible();
      await sendButton(marko.page).click();
      await expect(text(marko.page, 'This job is no longer open.')).toBeVisible();
      expect(Object.values(bidStatuses(jobs.bid.id)).filter((s) => s === 'Active')).toHaveLength(0);
      expect(jobRow(jobs.bid.id).status).toBe('Assigned');
    } finally {
      await marko.ctx.close();
      await ana.ctx.close();
    }
  });

  test('AC4 Jelena\'s withdraw dialog is open while Ana hires her: the withdraw is refused with "This bid can no longer be withdrawn." and she is hired', async ({ browser }) => {
    const jel = await userContext(browser, JELENA);
    const ana = await userContext(browser, ANA);
    try {
      const w = withdrawButton(jel.page, jobs.wd1.number, `${T6} ${P} wd1`);
      await expect(w).toBeVisible();
      await w.click();
      await expect(jel.page.getByRole('alertdialog', { name: 'Withdraw your bid?' })).toBeVisible();
      await openRequest(ana.page, jobs.wd1.id);
      await hireButton(ana.page, 'Jelena').click();
      await confirmHire(ana.page).click();
      await expect(text(ana.page, 'You hired Jelena.')).toBeVisible();
      await jel.page.getByRole('button', { name: 'Withdraw', exact: true }).filter({ visible: true }).click();
      await expect(text(jel.page, 'This bid can no longer be withdrawn.')).toBeVisible();
      expect(bidStatuses(jobs.wd1.id)[bids.wd1.jelena]).toBe('Accepted');
    } finally {
      await jel.ctx.close();
      await ana.ctx.close();
    }
  });

  test('AC4 Jelena withdraws first while Ana\'s page is stale: Hire Jelena gives "This worker is no longer available." and the other hire button stays', async ({ browser }) => {
    const jel = await userContext(browser, JELENA);
    const ana = await userContext(browser, ANA);
    try {
      await openRequest(ana.page, jobs.wd2.id);
      await hireButton(ana.page, 'Jelena').click();
      await expect(dialog(ana.page, 'Jelena')).toBeVisible();
      const w = withdrawButton(jel.page, jobs.wd2.number, `${T6} ${P} wd2`);
      await w.click();
      const del = jel.page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().includes('/api/bids/'));
      await jel.page.getByRole('button', { name: 'Withdraw', exact: true }).filter({ visible: true }).click();
      expect((await del).status()).toBe(204);
      await confirmHire(ana.page).click();
      await expect(text(ana.page, 'This worker is no longer available.')).toBeVisible();
      await expect(hireButton(ana.page, 'Nikola')).toBeVisible();
      await expect(text(ana.page, 'Jelena Petrović')).toHaveCount(0);
      expect(bidStatuses(jobs.wd2.id)[bids.wd2.jelena]).toBe('Withdrawn');
      expect(jobRow(jobs.wd2.id).status).toBe('Open');
    } finally {
      await jel.ctx.close();
      await ana.ctx.close();
    }
  });

  test('AC5 Nikola\'s bid is rejected by the hire of Jelena: his withdraw gets "This bid can no longer be withdrawn." and nobody is left active', async ({ browser }) => {
    const nik = await userContext(browser, NIKOLA);
    const ana = await userContext(browser, ANA);
    try {
      const w = withdrawButton(nik.page, jobs.nik.number, `${T6} ${P} nik`);
      await w.click();
      await expect(nik.page.getByRole('alertdialog', { name: 'Withdraw your bid?' })).toBeVisible();
      await openRequest(ana.page, jobs.nik.id);
      await hireButton(ana.page, 'Jelena').click();
      await confirmHire(ana.page).click();
      await expect(text(ana.page, 'You hired Jelena.')).toBeVisible();
      await nik.page.getByRole('button', { name: 'Withdraw', exact: true }).filter({ visible: true }).click();
      await expect(text(nik.page, 'This bid can no longer be withdrawn.')).toBeVisible();
      const st = bidStatuses(jobs.nik.id);
      expect(Object.values(st).filter((s) => s === 'Active')).toHaveLength(0);
      expect(st[bids.nik.nikola]).toBe('Rejected');
    } finally {
      await nik.ctx.close();
      await ana.ctx.close();
    }
  });
});
