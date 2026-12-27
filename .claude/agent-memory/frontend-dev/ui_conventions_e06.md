---
name: ui-conventions-e06
description: E06 frontend conventions (worker job page, dial helper, hire flow, Windows encoding gotcha)
metadata:
  type: project
---

- Worker job page: `src/features/jobs` (route `/jobs/[id]`, `useWorkerJob`, key `['jobs','worker',uid,id]`). Bid form now loads the job from this query (no cached Open jobs lookup); non-open or already-bid jobs `router.replace` to the job page.
- Generated schema types GET /api/jobs/{id} as WorkerJobResponse only; client shape is cast via `unknown` (`useMyRequest`) and detected by the `bids` key (`isClientShape`).
- Dialer: `src/lib/dial.{d.ts,native.ts,web.ts}`; shared `features/calls/CallSection` (selectable formatted phone + "Call <first name>"). Tests mock `@/lib/dial`.
- Hire: `requests/useHireBid` sets the request cache from the 200 answer; 404/409 invalidate detail + My requests. Confirm uses ref guard against double taps.
- Windows gotcha: editing files with non-ASCII via `python -` heredocs corrupts them (cp1252); use `PYTHONUTF8=1` and `encoding='utf-8'`, or the Edit tool.
- In RNTL tests always `await fireEvent...`; avoid rendering twice in one test with unmount.
