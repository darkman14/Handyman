---
id: US-0074
title: Worker who owes a rating can't bid
epic: E05
feature: F05.2
status: in-progress
---

## Story
As a client whose job was just finished, I want the worker to rate me before they can bid on their next job, so that ratings get written on both sides and clients build a reputation too.

## Acceptance criteria
- **AC1** Given I am Jelena (approved worker with a Done job, Ivana's, without my rating), when I fill in a valid bid on a matching open job and tap "Send bid", then `POST /api/jobs/{id}/bids` answers `409 rating_pending` and no bid is created. The app shows "Rate your finished job before sending a new bid." near the button and keeps what I typed.
- **AC2** Given Jelena sends a body that is also invalid (for example no fees), when it is sent, then the answer is still `409 rating_pending`, not `400`; the gate is checked before the body.
- **AC3** Given a worker whose only Done job already has their own rating (the client hasn't rated yet), when they bid validly, then the bid is created (`201`). Only the caller's own missing rating counts.
- **AC4** Given a worker whose jobs are only Assigned, Closed or Cancelled, or who has no hired jobs, when they bid validly, then the bid is created.
- **AC5** Given Jelena is gated, when she opens the app, then Open jobs, My bids and withdrawing still work (`GET /api/jobs/open`, `GET /api/bids/mine`, `DELETE /api/bids/{id}` are not gated).

## Business rules
- Rating gate: `POST /jobs/{id}/bids` returns `409 rating_pending` if the caller has any Done job without their rating (workflow.md section 2; slice 5 tests).
- Done: the worker can't bid until they rate (workflow.md section 2, Job lifecycle).
- Gate before the body, same as `POST /jobs` (E04 Q7, US-0060). The worker's Done job = a Done job whose accepted bid is theirs.

## UI notes
- Message as an alert near "Send bid" (announced, not colour only), form kept. No banner on the home and no rating form until E07 (decision Q8).
- String in `src/i18n/en.ts` (`bids` group).

## Out of scope
- Rating form, gate banner, revealing ratings (E07).

## Test notes
- Seeded users: Jelena Petrović +381600000102 (gated by Ivana's Done job; she already bid on Ana's job, so the test posts a fresh Appliance repair job in a Vračar or Zvezdara neighborhood, e.g. with Petar +381600000204). Nikola +381600000103 and Marko +381600000101 are not gated. If the dev DB lacks the seeded Done job, tests create one (job, accepted bid, Done) themselves.
- Edge cases: two Done jobs, one rated by her, one not (gated); a Done job rated only by the client (still gated for the worker); bid count unchanged after `409`; Jelena's gate doesn't affect Ivana's clients' views.

## Open questions
- none

## Decisions
- 2026-12-21 (Q8, decided by the human): the app shows the gate message only when "Send bid" is tapped; no up-front banner or check before opening the form until E07 (same as E04 Q7).
- 2026-12-21 (Q5, decided by the human): the gate is checked after the caller checks and before the body (`409 rating_pending` before `400`).

## Dependencies
- Depends on US-0072. Same rule as US-0060.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Worker_with_an_unrated_done_job_gets_409_rating_pending...; seeded Ivana Done job absent in dev DB) | pass (us-0074 spec: "AC1 a gated worker taps Send bid and sees the rating message near the button with the typed values kept; no bid is created") |
| AC2 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Worker_with_an_unrated_done_job_gets_409..., US_0069_to_0076_QaAdversarialTests.Check_order_...) | pass for a body without fields (us-0074 spec: "AC2 a body without fees from a gated worker is still 409 rating_pending, not 400"); FAIL for a wrongly typed body (400 before the gate): BUG-0073 (test "AC2 a wrongly typed body from a gated worker is still 409 rating_pending, not 400 (BUG-0073)") |
| AC3 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Only_the_callers_own_missing_rating_gates_a_bid, US_0069_to_0076_QaAdversarialTests.Rating_given_clears_the_gate_and_the_next_bid_succeeds) | pass (us-0074 spec: "AC3 a worker whose only Done job carries their own rating can bid (201)") |
| AC4 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Only_the_callers_own_missing_rating_gates_a_bid) | pass (us-0074 spec: "AC4 a worker with no hired jobs can bid (201); Assigned jobs never gate"; Nikola with an Assigned job in AC3) |
| AC5 | pass (US_0069_to_0076_OpenJobsAndBidsTests.A_gated_worker_can_still_list_open_jobs_see_my_bids_and_withdraw) | pass (us-0074 spec: "AC5 a gated worker still sees Open jobs and My bids and can withdraw") |

## Dev notes
