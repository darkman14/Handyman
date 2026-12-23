---
id: US-0078
title: Hire rules are enforced by the API
epic: E06
feature: F06.1
status: ready
---

## Story
As a client, I want the hire to follow the marketplace rules whatever app or tool sends it, so that only my own open job gets one worker from its real bids.

## Acceptance criteria
- **AC1** Given Ana's Open job with active bids from Jelena and Nikola (and a withdrawn bid from a third worker), when Ana calls `POST /api/jobs/{id}/hire` with `{ "bidId": <Jelena's bid> }`, then the answer is `200` with the updated job in the client shape of `GET /api/jobs/{id}` in status `assigned`; Jelena's bid is `accepted`, Nikola's `rejected`, the withdrawn bid stays withdrawn (not returned); `GET /api/jobs/mine` shows the same, with no worker phone on any bid (the hired worker's phone on the job page is US-0082).
- **AC2** Given no token, a blocked client, a user without a profile, or a worker or admin, when they call hire, then the answers are `401`, `403 user_blocked`, `404 profile_missing`, `403 not_allowed`, in that order, and nothing changes.
- **AC3** Given a client, when the body has no `bidId`, a non-GUID or a wrongly typed `bidId`, then `400 validation_failed` names `bidId`; given an unknown job or another client's job (Milan hiring on Ana's job), then `404 job_not_found`; given a job that is Assigned, Done, Closed or Cancelled, then `409 job_not_open`. Nothing changes.
- **AC4** Given Ana's Open job, when the `bidId` is unknown, belongs to another job, or belongs to a blocked worker, then `404 bid_not_found`; when it is a withdrawn bid of this job, then `409 bid_not_active`. Nothing changes and the job stays Open.
- **AC5** Given Ana's job is Assigned to Jelena, when Marko (matched) lists `GET /api/jobs/open`, Nikola sends `POST /api/jobs/{id}/bids` or withdraws his rejected bid, then the job is not listed, the bid is `409 job_not_open` and the withdraw is `409 job_not_open`. A client who owes a rating can still hire on another Open job (hire is not gated).

## Business rules
- Hire is client only, Open only, active bid of the job only (workflow.md section 2; `Job.Hire` refuses `job_not_open`, `bid_not_active`).
- Check order: caller checks, body, job lookup, job state, bid lookup, bid state (E06 Q5, decided 2026-12-23).
- Rating gate applies only to posting and bidding (workflow.md section 2).
- Blocked users' active bids are hidden (workflow.md section 2), so a blocked worker's bid is not hireable (`404`).

## UI notes
- None beyond US-0077 (API story; the app's messages for these codes are in US-0077 AC4/AC5).

## Out of scope
- Concurrency (US-0079); app screens (US-0077).

## Test notes
- Seeded users: Ana +381600000201 (job owner), Milan +381600000202 (other client), Jelena +381600000102 and Nikola +381600000103 (bidders), Marko +381600000101 (worker calling hire = 403, matched-elsewhere worker), Admin +381600000999, Petar +381600000204 blocked for the blocked checks, no-profile +381600000301. Ivana +381600000203 owes a rating: give her a test Open job with a bid for the not-gated check.
- Edge cases: `bidId` of an accepted bid on another job; extra body properties ignored; `bidId` as number or empty string; job id not a GUID (404 job_not_found with problem body); worker blocked after bidding then unblocked (bid hireable again); response never contains a phone of a non-hired worker.

## Open questions
- none

## Decisions
- 2026-12-23 (Q5, decided by the human): `200` with the updated job in the client shape of `GET /api/jobs/{id}`. Order: `401` → `403 user_blocked` → `404 profile_missing` → `403 not_allowed` → `400 validation_failed` `bidId` → `404 job_not_found` (unknown or another client's job) → `409 job_not_open` → `404 bid_not_found` (unknown, another job's bid, or a blocked worker's bid) → `409 bid_not_active` (withdrawn). Not rating-gated.
- 2026-12-23 (Q1, Q2, decided by the human): the accepted bid in the `200` answer and in `GET /api/jobs/{id}` carries the hired worker's phone while Assigned or Done (built in US-0082); `GET /api/jobs/mine` never carries a phone.

## Dependencies
- None (uses `Job.Hire`, E01).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | | |
| AC2 | | |
| AC3 | | |
| AC4 | | |
| AC5 | | |

## Dev notes
