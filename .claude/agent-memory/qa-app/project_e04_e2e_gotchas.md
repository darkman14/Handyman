---
name: e04-e2e-gotchas
description: Traps for the E04 (post a request, My requests, photos) Playwright specs - shared DB state, slow CLI, storage cleanup, picker, locale
metadata:
  type: project
---

- `npx supabase db query` costs ~5 s per call. Keep fixtures/cleanup to one call per test (`deleteClientData` in `frontend/e2e/e04-helpers.ts` takes several phones and only touches Storage when a photo was added). 70 E04 tests take about 35 min with `--workers=1`; budget for it and run in the background with a FINISHED marker file.
- SQL cannot delete from `storage.objects`; clean photos with `npx supabase storage rm -r ss:///job-photos/jobs/<jobId> --experimental --yes`.
- The dev DB is shared with qa-api and its seed can be stale (E04 run: Ana had only a leftover "QA photo flow" job, Ivana had no Done job). Never depend on seeded jobs; insert fixtures for a no-profile number (E04 specs own +381600000303; qa-api used 301/302 at the same time) with titles starting "QA e04" and delete them after.
- Area picker labels are "Show Zvezdara" / "Hide Zvezdara" (not "Show neighborhoods of ..."), and the stray top-level neighborhoods pollute the picker: call `cleanCities(page)` and wait for the show/hide button before reading `count()`.
- Dates follow the browser locale ("Dec 8, 2026" in en-US); use `test.use({ locale: 'en-GB' })` to assert "8 Dec 2026".
- Browser `fetch` to the API fails with "Failed to fetch" (no CORS headers) for oversize request lines (10 KB cursor); use `page.request` for those.
- expo-image-picker on web throws for non-image files, which `usePhotoPicker` turns into the generic error (BUG-0064).
- Do not pipe node scripts through bash with nested quotes/backticks (it executes the backticks); write the file with the Write tool (only allowed inside frontend/e2e or docs/backlog) or use a node script in the scratchpad.
