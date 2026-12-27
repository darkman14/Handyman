---
id: BUG-0100
title: A worker who opens the client route /requests/<id> sees a broken request page ("Jurija Gagarina undefined", "Bids (0)", "Add photos")
story: US-0080
criterion: AC5
severity: low
status: closed
found-by: qa-app
---

## Steps to reproduce
1. Sign in on web as Marko (+381600000101, approved electrician).
2. Take the id of an Open electrical job in his trade and neighborhoods (or a job he has a bid on, in any status).
3. Open `http://localhost:8081/requests/<job id>` directly (typed URL, an old link, a client link forwarded to a worker).

## Expected
The request route is a client page. A worker should be sent to the job page `/jobs/<id>` (as a client on `/jobs/<id>` is sent to `/requests/<id>`), or back home, or see "We couldn't find this request.". Never a client page filled with worker data.

## Actual
Since E06 (`GET /api/jobs/{id}` now answers workers with `WorkerJobResponse`, US-0080 Q6) the API answers `200` to this worker, and `RequestDetailScreen` renders the worker shape as if it were the client shape:
- the address reads "Jurija Gagarina undefined" (a worker view has no `houseNumber`);
- "Bids (0)" and "No bids yet" (a worker view has no `bids`), although the job may have bids;
- an "Add photos" button for a job that is not the worker's (the API refuses the upload; the worker only sees an error after picking files);
- the title "Request #n" and the badge "Open" as if it were his own request.
`RequestDetailScreen` only handles `403 not_allowed` (sends home); that code is no longer what a matched worker or bidder gets.

## Evidence
- Failing test: `us-0080-worker-opens-a-job.spec.ts` "BUG-0100 a worker who opens the client route /requests/<id> ..." (red until fixed).
- Screenshot: `frontend/e2e/artifacts/bug-0100-worker-on-request-route.png` (written by the test).
- Page text captured by the test: "Request #2403 / QA e06 0080 open / Open / ... / Address / Jurija Gagarina undefined / Bežanijska kosa, Novi Beograd / Photos / No photos yet / Add photos / Bids (0) / No bids yet / Back".
- No private data leaks (the API sends the street only); this is a wrong-screen defect, hence low.

## Suggested fix (optional)
In `RequestDetailScreen` / `useMyRequest`, treat an answer without a `bids` array (the same `isClientShape` check `WorkerJobScreen` uses in reverse) as "not my request": `router.replace(jobRoute(id))` for a worker, or show the not-found state. Add a Jest test for a worker-shaped answer on the request route.

## Fix evidence
- `RequestDetailScreen` treats an answer without `bids` (`isClientShape` from `useWorkerJob.ts`, in reverse) as a worker and does `router.replace` to `/jobs/<id>`; the loading screen shows meanwhile, so the client page never renders. Client behaviour is unchanged.
- Jest: `RequestDetail.test.tsx` "BUG-0100 sends a worker who gets the worker shape to the job page without showing the client page".
- Related web change: the "Call <name>" button is now a real `<a href="tel:...">` (`src/ui/LinkButton.web.tsx`), tested in `src/ui/LinkButton.test.tsx`.

## QA verification (2026-12-24, commit 92c3887)
- `us-0080-worker-opens-a-job.spec.ts` "BUG-0100 a worker who opens the client route /requests/<id> ..." now passes (full E05+E06 run, `--workers=1 --retries=0`): the worker lands on `/jobs/<id>`, the client page never shows.
- Call button: the web "Call <name>" is now a link (role `link`, same accessible name, `href="tel:..."`, 44 px); specs us-0081/us-0082 updated to assert the role and the `tel:` href.
