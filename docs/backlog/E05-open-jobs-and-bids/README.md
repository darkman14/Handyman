---
id: E05
title: Workers find matching jobs and send bids
slice: 5
status: draft
---

## Goal
A busy electrician opens the app and sees only the open jobs they can actually take: their trades, in the neighborhoods they cover, with the neighborhood and street so they can judge the drive. They send one bid per job (arrival window with a start and an end date and time, overnight allowed; diagnostic fee, hourly rate, optional note), follow their bids in My bids and can withdraw a bid while the job is still open. The client already sees new bids in My requests and on the request page (E04), so after this epic the post → bid half of the marketplace works end to end. The API owns every rule:
- Only approved workers see open jobs and bid.
- Matching is by trade and covered neighborhood.
- One bid per worker per job; a withdrawn bid still blocks a new one.
- The rating gate stops a worker with an unrated Done job from bidding.
- Open-job and bid responses never contain house number, entrance, floor, apartment, address note or any phone.

Already built that this epic uses (don't rebuild):
- `Bid` entity and `bids` table with `BidStatus` Active / Accepted / Rejected / Withdrawn, unique (`job_id`, `worker_id`), xmin concurrency token (E01). There is no domain method for creating or withdrawing a bid yet.
- `worker_trades`, `worker_areas` (neighborhood level) and `worker_profiles.approved_at`, cleared when an approved worker changes trades or coverage (E03, US-0027).
- `GET /api/me` returns `worker.approved`; the worker home already shows the pending banner "Your profile is waiting for approval. You'll see jobs once an admin approves it." (E03).
- `GET /api/jobs/mine` and `GET /api/jobs/{id}` (client only) already show the client every active, accepted and rejected bid, never withdrawn ones, never a worker phone, never a blocked worker's bids (US-0057, US-0062). A bid sent in E05 shows up there with no client-side work.
- Cursor paging convention and implementation of `GET /api/jobs/mine` (US-0057, workflow.md section 4).
- The `rating_pending` check of `POST /api/jobs` (US-0060) and the caller-check order of the client endpoints (`ClientCaller`).
- Seeded bids: Ana's dishwasher job has active bids from Jelena and Nikola; Ivana's Done job has Jelena's accepted bid (US-0006).

## Success measure
- On a fresh seed Marko sees Milan's electrical job in Open jobs, sends a bid in under 1 minute on web, iOS and Android, and Milan sees "1 bid" in My requests.
- API tests prove: matching by trade and neighborhood; only approved workers list and bid; one bid per job (also after withdrawing and under a double tap); `rating_pending` stops bidding; no open-job, bid or My bids response contains house number, entrance, floor, apartment, address note or a phone.
- In the pilot: share of open jobs with at least one bid within 24 hours, and median time from post to first bid.

## Features
- F05.1 Open jobs
- F05.2 Send a bid
- F05.3 My bids

## Rules for this epic
- **Worker only.** `GET /api/jobs/open`, `POST /api/jobs/{id}/bids`, `GET /api/bids/mine` and `DELETE /api/bids/{id}` are for workers. Check order (same as E04): `401` → `403 user_blocked` → `404 profile_missing` → `403 not_allowed` (client or admin) → approval (Q1) → `409 rating_pending` (bids only) → `400 validation_failed` (body or cursor) → job/bid lookup and state.
- **Approval (Q1).** A pending or re-pending worker can't list open jobs or bid (`403 worker_not_approved`). They can still see My bids and withdraw an active bid.
- **Matching.** An open job is listed for a worker when its trade is one of the worker's trades and its neighborhood is one of the worker's covered neighborhoods, its status is Open, its client is not blocked, and the worker has no bid on it in any status (workflow.md section 4: "not yet bid on"; E01: withdrawn still blocks rebidding).
- **Address privacy.** Workers in E05 get the neighborhood (with municipality) and street only. Never house number, entrance, floor, apartment, address note, client phone (workflow.md section 2). This also holds in My bids for a bid that was accepted; the hired worker's full address comes in E06.
- **Paging.** `GET /jobs/open` and `GET /bids/mine` use the section 4 cursor convention: opaque `cursor`, 20 per page, newest first by created time then id, `{ items, nextCursor }`, invalid cursor `400 validation_failed` naming `cursor`, "Load more" in the app.
- **Rating gate.** `POST /jobs/{id}/bids` answers `409 rating_pending` while the worker has a Done job without their rating, checked before the body (same as US-0060). Listing, My bids and withdrawing are not gated.

## Out of scope
- Worker view of `GET /api/jobs/{id}` (job detail filtered by role), hiring, bid comparison, full address for the hired worker, "not selected" notices (E06). **Carry to E06 (Q3):** worker job detail with photos; E05's bid route opened directly goes back to Open jobs.
- Gate banner on the home and the rating form (E07).
- Notifying matched workers of new jobs and clients of new bids, inbox (E08).
- Admin approving workers (E10); tests set `approved_at` themselves.
- Editing a bid, bidding again after withdrawing, filtering or search in Open jobs, sorting by distance.
- **Carry to E06:** decide what My bids shows for an accepted bid once the job is Assigned (full address, client phone, "Call"); E05 keeps street only.
- **Carry to E08:** paging convention for `GET /notifications`.

## Suggested delivery order
US-0069 → US-0070 → US-0072 → US-0073 → US-0074 → US-0075 → US-0076 → US-0071 (US-0071 checks all four endpoints, so it lands last or extends each one as it lands).

## Open questions (epic level)
- none

## Decisions
All decided by the human on 2026-12-21, accepting the PO recommendations:
- 2026-12-21 (Q1): a pending or re-pending worker gets `403 worker_not_approved` on `GET /jobs/open` and `POST /jobs/{id}/bids`; the app shows the existing approval banner. My bids and withdraw stay allowed (US-0071).
- 2026-12-21 (Q2): open-job item = id, number, title, description, trade, neighborhood with municipality, street, created time, photo count. No client name, id or phone, no photo URLs in E05 (US-0069).
- 2026-12-21 (Q3): no worker job detail in E05. The bid route opened directly (web reload, shared link) goes back to Open jobs. Worker job detail with photos comes in E06 (US-0072).
- 2026-12-21 (Q4): bid limits: window start not before now (1 minute leeway), start within 30 days, end after start, window at most 12 hours; diagnostic fee 0-100,000 RSD; hourly rate 1-100,000 RSD; whole numbers; note optional, trimmed, max 500 (US-0073).
- 2026-12-21 (Q5): bid: caller checks → `409 rating_pending` → `400` body → `404 job_not_found` (unknown, unmatched or blocked client's job) → `409 job_not_open` → `409 already_bid` (also after withdrawn). Withdraw: `204`, `404 bid_not_found`, `409 job_not_open` (job state first), `409 bid_not_active` (US-0073, US-0076).
- 2026-12-21 (Q6): My bids = all own bids including withdrawn, newest first, job number, title, trade, neighborhood with municipality, street, job status, bid window, fees, note, status, created time; bids on blocked clients' jobs hidden; accepted bids show street only (US-0075).
- 2026-12-21 (Q7): `POST /jobs/{id}/bids` answers `201` with the bid in the My bids item shape (US-0072).
- 2026-12-21 (Q8): the app shows the rating gate only when "Send bid" is tapped; no up-front banner until E07 (US-0074).
- 2026-12-22 (decided by the human): the arrival window is entered with its own date and time for the start and for the end ("From date/time", "To date/time"), so "23:00 today to 01:00 tomorrow" is possible; "23:00 to 01:00 on the same day" is an end before the start and is refused. The app works in device local time; the API and database keep UTC instants (the app converts on send and on display). "To date" defaults to "From date" and the worker changes it for an overnight window. My bids and the bid summary on the client's request views show both dates when the ends fall on different days. Q4 limits unchanged (US-0072, US-0073, US-0075).

## workflow.md changes
- Section 4 error code list gets `worker_not_approved` and `bid_not_active` (added by the tech lead; `bid_not_found` is covered by `<thing>_not_found`).
