---
name: e05-e2e-gotchas
description: Traps for the E05 (open jobs, bids, My bids, withdraw) Playwright specs - fixtures, timing, body capture, tooling limits
metadata:
  type: project
---

- Helpers: `frontend/e2e/e05-helpers.ts` (insertJob5, insertBid5 with start/end, insertManyJobs/Bids, hire, rate, cleanup5, fillBid/validBid, openRow). Every fixture title starts "QA e05" and `cleanup5()` removes jobs, bids and ratings in one CLI call. Marko's `approved_at` and blocked users are restored in `finally`/afterAll.
- A spec file with a fixture beforeAll costs 1-4 min (CLI about 5 s per statement); 50 tests = about 20 min with `--workers=1`. Run in the background with output to the scratchpad and poll with a bounded `until` loop (a foreground call over 120 s is moved to background).
- A failed test makes Playwright re-run beforeAll for the next test (worker restart): fixtures must tolerate cleanup5 running first. A bare `cat >> /dev/null` in Bash hangs (reads stdin).
- Reading `body.innerText` right after the section heading is visible races the list load: wait for a row text first.
- `request.postDataJSON()` returned null for the app's POST bid; capture the body in `page.route` (`route.request().postData()`) instead.
- `app.jobs.created_at` and `house_number` are NOT NULL (raw inserts must set them). The bid response uses `jobStreet`, not `street`.
- Signing in a second user on the same page after a no-profile sign-in hangs on /code; use `browser.newContext()` per user.
- The Playwright MCP browser is not installed here (chrome missing); exploratory checks (390 px, dark mode, keyboard) were done as scripted specs with screenshots under e2e/artifacts.
- Typed-wrong bid bodies (string/fraction for amounts) are rejected by model binding: 400 without `errors` and before the rating gate (BUG-0072, BUG-0073).
- Serial describe + a red known-bug test: put the red test last so it does not skip the others.
