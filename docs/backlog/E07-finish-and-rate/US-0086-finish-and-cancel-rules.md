---
id: US-0086
title: Finish and cancel rules are enforced by the API
epic: E07
feature: F07.1
status: done
---

## Story
As a client or a hired worker, I want only the right people to finish or cancel our job, and only at the right moment, so that nobody else can end it.

## Acceptance criteria
- **AC1** Given `POST /api/jobs/{id}/cancel` or `/finish`, when the caller has no valid token, is blocked, or has no profile, then the answer is `401`, `403 user_blocked` or `404 profile_missing`, in that order, before any job lookup.
- **AC2** Given an admin calls cancel or finish, or a worker who can open an Open job (they bid on it, or are approved and match it) calls cancel on it, then `403 not_allowed` and the job is unchanged.
- **AC3** Given an unknown job, another client's job, an Open job the worker can't open, a job that is no longer Open where the worker isn't the hired one (no bid, rejected or withdrawn bid), or any job whose client is blocked when a worker calls, then cancel and finish answer `404 job_not_found` and the job is unchanged. A worker calling finish on an Open job also gets `404 job_not_found`.
- **AC4** Given the job's client or hired worker, when they cancel a Done, Closed or Cancelled job, then `409 job_not_cancellable`; given the client or hired worker finishes a job that is Done, Closed or Cancelled, or the client finishes an Open one, then `409 job_not_assigned`. Nothing changes.
- **AC5** Given a hired worker whose approval is pending again, or a caller who owes a rating on another job, when they finish or cancel this Assigned job, then it succeeds with `200`.

## Business rules
- Client: cancel from Open or Assigned; hired worker: cancel from Assigned; both: finish from Assigned (workflow.md section 2 and section 4; E07 Q1).
- Blocked users get `403 user_blocked`; a blocked client's job is hidden from workers (workflow.md section 2; E06 Q6).
- All errors are problem+json with a stable `code` (workflow.md section 4).

## UI notes
- No new screens. Messages are in US-0083, US-0085 and US-0096.

## Out of scope
- Simultaneous requests (US-0087); what admin blocking does to running jobs (E10).

## Test notes
- Seeded users: Ana +381600000201, Milan +381600000202 (another client), Jelena +381600000102 (hired), Nikola +381600000103 (rejected), Marko +381600000101 (no bid), Admin +381600000999, no-profile number +381600000301, Petar +381600000204 as the blocked user.
- Edge cases: repeat the same call twice; malformed job id; an unexpected body is ignored; assert the stored status and finish time as well as the code; a client whose hired worker is blocked can still cancel and finish.

## Open questions
- none

## Decisions
- 2026-12-26 (Q1, Q6, decided by the human): client and hired worker can cancel an Assigned job, only the client an Open one (`403 not_allowed` for a worker who can see it); codes as written, `404` for everyone who isn't part of the job.

## Dependencies
- Depends on US-0083, US-0085 and US-0096.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): US_0086_FinishRulesTests AC1_*, US_0086_CancelRulesTests AC1_*, Cancel_returns_401_without_a_token | |
| AC2 | pass (api): AC2_Admin_gets_403_not_allowed (finish and cancel), Cancel_returns_403_not_allowed_to_a_worker_who_can_see_the_open_job | |
| AC3 | FAIL (api) cancel by rejected or withdrawn bidder on a non-Open job gives 403 not 404, BUG-0101: AC3_Cancel_by_a_rejected_bidder_is_404_job_not_found_on_an_assigned_job, AC3_Cancel_by_a_worker_whose_bid_was_withdrawn_..., AC3_Cancel_by_a_rejected_bidder_is_404_on_a_cancelled_or_done_job_too; finish side passes | |
| AC4 | pass (api): AC4_Client_and_hired_worker_get_409_job_not_cancellable_and_nothing_changes, AC4_Client_and_hired_worker_get_409_on_a_finished_state_job, AC4_Client_on_an_open_job_gets_409_job_not_assigned | |
| AC5 | pass (api): AC5_Hired_worker_with_approval_pending_again_can_finish / can_cancel, AC5_A_caller_who_owes_a_rating_on_another_job_can_finish / cancel | |

## Dev notes
