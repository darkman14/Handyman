---
name: e06-e2e-gotchas
description: Traps for the E06 (hire, worker job page, call buttons) Playwright specs - helpers, fixtures, browser install, tel on web, route quirks
metadata:
  type: project
---

- Helpers: `frontend/e2e/e06-helpers.ts` (re-exports e05-helpers; job6/bid6 with FIXED instants W1/W2, hire6 also rejects other active bids, cleanup6(prefix), userContext, nextJobJson, watchHire). `export *` from e05 does NOT carry `API`: import it from e03-helpers (an undefined API made fetch hit the web server and answer 200).
- Playwright browsers can vanish between sessions ("Executable doesn't exist ... chromium_headless_shell-1248"): `npx playwright install chromium` fixes it (MCP browser still unusable).
- Fixture ages: bids inserted "5 minutes ago" read "8 minutes ago" minutes later; assert `/^Sent \d+ minutes ago$/`.
- My bids label for a Cancelled job is "Job cancelled" only for ACTIVE bids; a Rejected bid on a cancelled job says "Not selected".
- Open jobs hides jobs the worker has a bid on, so "Open job #n title" (Open jobs card) and the My bids "Open job" button never collide on one job.
- (fixed, BUG-0100 closed) A worker on `/requests/<id>` (matched or bidder) gets a broken client page since E06 (BUG-0100); the client on `/jobs/<id>` is redirected correctly.
- Web "Call <name>" is now an `<a href=tel:>` (role link; callButton helper uses link); headless Chromium stays on the page, the number is selectable text. ConfirmDialog traps Tab and Escape returns focus to the trigger.
- Do not use `describe.configure({ mode: 'serial' })` for long fixture specs: one failure skips the rest and the retry costs another 3 min beforeAll. Photos on fixtures: clean with `deleteClientData` from e04-helpers (storage).
- Full E06 run (46 tests, 6 files) takes about 25 min with `--workers=1`.
- Since E06 Open jobs rows and My bids "Open job" buttons share the accessible name "Open job #n title": openRow filters hasText ' · ' (trade/area line) to pick the Open jobs card. Bid route reload no longer bounces home. Full us-0069..0082 run = 96 tests, ~1.1 h.
- E07: Jelena (+381600000102) owes a rating from a stray Done job ("Washing machine will not spin"), so her bids hit 409 rating_pending: use Nikola for UI bid sends. `await import('./e06-helpers')` gives undefined named exports; import statically. Playwright wipes e2e/artifacts on each run. Regression bundle us-0062/63/75/77 = 36 tests, 20 min.
