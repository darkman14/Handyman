---
id: E06
title: Clients hire a worker and the hired worker gets the address
slice: 6
status: draft
---

## Goal
Ana compares the bids on her dishwasher request (each worker's name, rating, arrival window and fees) and taps "Hire Jelena". From that moment the job is hers and Jelena's: the request shows "Worker hired", Jelena opens the job and sees the full address (house number, entrance, floor, apartment, note) and a "Call Ana" button. Nikola, who also bid, sees "Not selected" and still only the street. Workers can now open a job before bidding (description, photos, neighborhood and street) instead of bidding from the list row. The API owns every rule:
- Only the job's client hires, only an Open job, only an active bid of that job.
- Hiring is atomic: of two concurrent hires one wins (`200`), the other gets `409 job_not_open`.
- After a hire the job is Assigned, the hired bid Accepted, every other active bid Rejected, withdrawn bids stay Withdrawn. No bid is ever left Active on a job that is not Open, also when a new bid or a withdraw races the hire.
- The full address and the client's phone go only to the hired worker; every other worker response keeps neighborhood and street only (workflow.md section 2, Address visibility).

Already built that this epic uses (don't rebuild):
- `Job.Hire(bid, jobBids)` domain method: Open -> Assigned, bid Active -> Accepted, other Active -> Rejected, Withdrawn untouched, sets `AcceptedBidId`; refuses `job_not_open`, `bid_not_active`, `bid_job_mismatch` (E01, US-0013). `Job` and `Bid` carry the `xmin` concurrency token (E01, BUG-0008).
- `Bid.Create` and `Bid.Withdraw` domain methods, `CreateBid` (per-worker advisory lock, reads the job status without a lock) and `WithdrawBid` (per-bid advisory lock, reads the job status without a lock) (E05). E06 must close the gap that these do not serialize with a hire (US-0079).
- Client request page (`RequestDetailScreen`, `GET /api/jobs/{id}` client-only via `ClientCaller` + `ClientJobProjection`): full address, photos, bid cards with worker name, rating ("★ 4.5 (12)" or no ratings), arrival window (two dates when the ends fall on different days, E05 2026-12-22), fees, note, sent time, and "Hired" / "Not selected" badges for accepted/rejected bids. No hire button yet.
- My requests list with status "Worker hired" for Assigned; bid count = active + accepted + rejected (E04 Q9).
- My bids (`GET /api/bids/mine`) with labels "Waiting for the client" / "Hired" / "Not selected" / "Withdrawn" / "Job cancelled"; withdraw only on active bids of Open jobs; street only even for an accepted bid (E05 Q6).
- Open jobs (`GET /api/jobs/open`) lists only Open jobs, so an Assigned job already disappears from it; bid form at `/jobs/[id]/bid`.
- Caller checks `ClientCaller` and `WorkerCaller` (`Require`, `RequireApproved`); a worker calling `GET /api/jobs/{id}` today gets `403 not_allowed`.
- Seed: Ana's Open dishwasher job with active bids from Jelena and Nikola; Ivana's Done job with Jelena's accepted bid. No Assigned sample job (E02 decision); tests hire or insert.

## Success measure
- On a fresh seed Ana hires Jelena in under 30 seconds on web, iOS and Android; Jelena then opens the job from My bids, sees the house number and taps "Call Ana"; Nikola sees "Not selected" and no house number.
- API tests prove: two concurrent hires give one `200` and one `409 job_not_open`; a bid or withdraw racing a hire never leaves an Active bid on an Assigned job; the hired worker's job detail has the full address and client phone; every other worker response (job detail, open jobs, My bids) has no house number, entrance, floor, apartment, address note, client name or phone.
- In the pilot: share of jobs with bids that get a hire within 24 hours; median time from first bid to hire.

## Features
- F06.1 Hire a worker
- F06.2 Worker job detail

## Rules for this epic
- **Check order.** Same as E04/E05: `401` → `403 user_blocked` → `404 profile_missing` → `403 not_allowed` (wrong role) → approval where it applies → `400 validation_failed` (body) → lookup `404` → state `409`.
- **Hire.** `POST /api/jobs/{id}/hire` with `{ bidId }`, client only, not rating-gated (the gate is only on `POST /jobs` and `POST /jobs/{id}/bids`, workflow.md section 2). Answer and codes per Q5.
- **Address privacy.** Full address (house number, entrance, floor, apartment, address note), client name and client phone only to the hired worker, only while Assigned or Done (Q2, Q3). The hired worker's phone only to the client, on the accepted bid of `GET /api/jobs/{id}`, only while Assigned or Done (Q1). Hidden fields are not serialized at all (not `null`).
- **No un-hire.** A client can't change the hired worker; to drop the hire they cancel the job (E07, Q7).

## Out of scope
- Cancelling a job (Open or Assigned) and a cancel racing a hire. **Carry to E07:** `POST /jobs/{id}/cancel` must serialize with hire, bid and withdraw the same way as US-0079.
- Finish, rating, gate banner (E07).
- Notifications to the hired worker ("You were hired") and to the other bidders ("not selected"), inbox (E08). Until then they see it on refresh.
- Sorting, filtering or shortlisting bids; messaging between client and worker; worker phone on bids before the hire.
- Admin view of hires (E10).

## Suggested delivery order
US-0078 → US-0077 → US-0079 → US-0080 → US-0081 → US-0082.

## Open questions (epic level)
- none

## Decisions
All decided by the human on 2026-12-23, accepting the PO recommendations:
- 2026-12-23 (Q1, decided by the human): the client gets the hired worker's phone and a "Call <first name>" button on the accepted bid only, on the request page only (`GET /api/jobs/{id}`, never `GET /api/jobs/mine`), while the job is Assigned or Done (US-0082).
- 2026-12-23 (Q2, decided by the human): the hired worker's full address, client name and phone, and the client's view of the hired worker's phone, are shown while the job is Assigned or Done; Closed and Cancelled fall back to street only and no phone (US-0081, US-0082).
- 2026-12-23 (Q3, decided by the human): the hired worker sees the client's name and phone (US-0081).
- 2026-12-23 (Q4, decided by the human): My bids rows stay street only (E05 Q6), also for the hired bid; each row gets "Open job" to the job page, the only place with the full address (US-0080, US-0081).
- 2026-12-23 (Q5, decided by the human): `POST /api/jobs/{id}/hire` answers `200` with the updated job in the client shape of `GET /api/jobs/{id}`. Order: `401` → `403 user_blocked` → `404 profile_missing` → `403 not_allowed` → `400 validation_failed` `bidId` → `404 job_not_found` (unknown or another client's job) → `409 job_not_open` → `404 bid_not_found` (unknown, another job's bid, or a blocked worker's bid) → `409 bid_not_active` (withdrawn). Not rating-gated (US-0078).
- 2026-12-23 (Q6, decided by the human): a worker may open a job (`GET /api/jobs/{id}`) when they have a bid on it in any bid status (incl. rejected and withdrawn) and any job status, approval not needed; or when approved, matched by trade and neighborhood, without a bid, and the job is Open. A pending or re-pending worker without a bid gets `403 worker_not_approved`; everyone else, and any job of a blocked client, `404 job_not_found`. Photos (signed URLs) go to all of them. **Supersedes E05 Q3** (bid route opened directly went back to Open jobs; now the job page and bid route load from their URL) (US-0080).
- 2026-12-23 (Q7, decided by the human): no un-hire and no switching bidders; the only way out is cancelling the job (E07).
- 2026-12-23 (Q8, decided by the human): race outcomes accepted: a bid racing a hire is either created first and ends Rejected, or gets `409 job_not_open`; a withdraw and a hire of the same bid: whichever saves first wins, the other gets `409` (`job_not_open` for the withdraw, `bid_not_active` for the hire); no bid is ever left active on a job that is not Open (US-0079).
- 2026-12-23 (Q9, decided by the human): copy accepted: "Hire <first name>", dialog "Hire Jelena?" / "Jelena will see your full address and phone number. The other workers will see they weren't selected." / "Hire" / "Not now", banner "You hired Jelena.", "This request is no longer open.", "This worker is no longer available.", "Open job", "Your bid", "Call <first name>", worker badge "You're hired" (US-0077, US-0080, US-0081, US-0082).

## workflow.md changes (for the tech lead; the PO does not edit workflow.md)
- Section 2, Address visibility: "Bids shown to the client ... never the worker's phone" gets "except the hired worker's phone on the accepted bid" (Q1); the hired worker also sees the client's name (Q3); full address and phones only while Assigned or Done (Q2).
- Section 4: `GET /jobs/{id}` for a worker returns the worker view with the access rule of Q6; `POST /jobs/{id}/hire` answers `200` with the client job (Q5).
