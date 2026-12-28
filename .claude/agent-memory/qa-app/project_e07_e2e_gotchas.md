---
name: e07-e2e-gotchas
description: Traps for E07 cancel specs (us-0084/0096): bid windows, dialog fade, shared Jelena list, run times
metadata:
  type: project
---

- Fixed bid instants like 2027-03-10 are now beyond the API's "start within 30 days" rule: for API bids use `Date.now() + 2 days`; DB-inserted fixtures can keep W1.
- ConfirmDialog fades out for a moment after confirm: while it fades, "Cancel request"/"Cancel job" resolves to 2 buttons (strict violation, not retried). Assert `dlg toHaveCount(0)` before touching the page button.
- Seeded Jelena's My bids list holds many other "Hired" cards: scope label checks to the job's own card, never page-wide counts.
- Each sql() CLI call is slow, a 10-job beforeAll costs minutes: us-0084 ~15 min, us-0096 ~8 min, regression (0083,77,80,81,82,75 = 51 tests) ~23 min. Poll logs with sleep < 120 s.
- Detached runs: `(E2E_SKIP_BUILD=1 nohup npx playwright test ... > /d/x.log 2>&1 &)` from frontend.
- US-0085 spec (12 tests): 13-job beforeAll + afterEach cleanup = ~30 min; hire Stefan (not Jelena), Nikola rejected. Worker job JSON legitimately has `client` (name/phone) while Assigned/Done. A second `home()` on the same page fails (signed in already): use userContext. Regression bundle 0075/77/80-82/83/84/96 = 74 tests, 38 min. My bids label for accepted+Done is now "Job finished" (BUG-0102).
