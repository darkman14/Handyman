---
id: US-0087
title: Only one outcome wins when a cancel or finish races another action
epic: E07
feature: F07.1
status: done
---

## Story
As a client or a worker acting at the same moment as someone else, I want one consistent result, so that nobody drives to a cancelled job or finishes a job that was called off.

## Acceptance criteria
- **AC1** Given an Open job with an active bid, when the client's hire and cancel arrive together, then either the cancel wins and the hire gets `409 job_not_open`, or the hire saves first and the cancel then cancels the Assigned job (both `200`). The job always ends Cancelled.
- **AC2** Given an Open job, when a matching worker's bid and the cancel arrive together, then the cancel answers `200`, and the bid is either created (`201`) or refused with `409 job_not_open`; no bid is created after the cancel.
- **AC3** Given an active bid, when its withdraw and the cancel arrive together, then the cancel answers `200`, and the withdraw answers `204` (bid `withdrawn`) or `409 job_not_open` (bid still `active`).
- **AC4** Given an Assigned job, when one side's finish and the other side's cancel arrive together (both ways round), then exactly one answers `200`; the other gets `409 job_not_cancellable` or `409 job_not_assigned`, and the job ends Done or Cancelled to match.
- **AC5** Given an Assigned job, when both sides finish together, both sides cancel together (the job names the one that got `200` as who cancelled), or one side double taps finish or cancel, then one answers `200` and the other a `409`, never a `500`. Each race in AC1 to AC5 is repeated at least 20 times in the tests.

## Business rules
- Allowed transitions only (workflow.md section 2, Job lifecycle).
- Cancel gets the same guarantee as the hire in US-0079 (carried over from E06). The existing per-job lock must be taken first by cancel and finish too (tech lead's constraint).

## UI notes
- No new screens. Losers see the messages of US-0077, US-0083, US-0085, US-0096, "This job is no longer open." (bid form) or "This bid can no longer be withdrawn." (My bids).

## Out of scope
- Two ratings at once (US-0091).
- A photo being added while the request is hired or cancelled: harmless, the photo stays on the job.

## Test notes
- API tests with real parallel requests against Testcontainers Postgres; assert the final job and bid rows as well as status codes.
- Seeded users: Ana +381600000201, Jelena +381600000102, Nikola +381600000103, Marko +381600000101, on jobs the tests create.
- Edge cases: hire, bid, withdraw and cancel all at once; no deadlock when many jobs are cancelled and bid on in parallel; the loser leaves nothing half-written.

## Open questions
- none

## Decisions
- 2026-12-26 (Q1, Q11, decided by the human): race outcomes accepted; the hired worker's cancel gets the same guarantee.

## Dependencies
- Depends on US-0083, US-0085, US-0086 and US-0096. Builds on US-0079.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): AC1_Hire_and_cancel_race_the_job_always_ends_cancelled (20 rounds) | |
| AC2 | pass (api): AC2_Bid_and_cancel_race_no_bid_is_created_after_the_cancel (20 rounds) | |
| AC3 | pass (api): AC3_Withdraw_and_cancel_race_withdraw_is_204_or_409_and_the_bid_matches (20 rounds) | |
| AC4 | pass (api): AC4_Finish_and_cancel_race_both_ways_exactly_one_wins_and_the_job_matches (20 rounds) | |
| AC5 | pass (api): AC5_Both_sides_finishing_together, AC5_A_double_tap_on_finish, AC5_Client_and_worker_cancelling_together, AC5_A_double_tap_on_cancel (20 rounds each), Hire_bid_withdraw_and_cancel_all_at_once, Many_jobs_cancelled_and_bid_on_in_parallel | |

## Dev notes
