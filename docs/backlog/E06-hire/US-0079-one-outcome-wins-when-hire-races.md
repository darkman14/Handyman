---
id: US-0079
title: Only one outcome wins when a hire races another action
epic: E06
feature: F06.1
status: in-progress
---

## Story
As a client hiring from two devices, or while workers are still bidding and withdrawing, I want exactly one consistent result, so that two workers never both think they were hired and no worker waits on a job that is already taken.

## Acceptance criteria
- **AC1** Given Ana's Open job with active bids from Jelena and Nikola, when two hires (Jelena's bid and Nikola's bid) are sent at the same time, then one answers `200` and the other `409 job_not_open`; afterwards exactly one bid is `accepted`, the other `rejected`, and the job's accepted bid is the accepted one. Repeated at least 20 times in the test, always the same.
- **AC2** Given the same bid is hired twice at the same time (double tap, two tabs), then one answers `200` and the other `409 job_not_open`, never a `500` or a second save.
- **AC3** Given a matched worker sends `POST /api/jobs/{id}/bids` while the hire is saving, then either the bid is created first (`201`) and ends `rejected` after the hire, or the bid gets `409 job_not_open`. After both finish no bid on the job is `active`.
- **AC4** Given Jelena withdraws her bid while Ana hires that same bid, then exactly one of them succeeds: hire `200` and withdraw `409 job_not_open`, or withdraw `204` and hire `409 bid_not_active`. Never an `accepted` bid that is also withdrawn, never an Assigned job whose accepted bid is withdrawn.
- **AC5** Given Nikola withdraws his bid while Ana hires Jelena, then both may succeed or the withdraw gets `409 job_not_open`; afterwards Nikola's bid is `withdrawn` or `rejected`, never `active`, and every conflict is a problem+json `409` with a stable code, never `500`.

## Business rules
- Hiring is atomic with the `Job` concurrency token; the second hire gets `409 job_not_open` (workflow.md section 2).
- One bid per worker per job; a bid is only created and withdrawn while the job is Open (workflow.md section 2, section 4).
- `CreateBid` and `WithdrawBid` (E05) read the job status without locking against a hire; this story closes that gap (E05 handover). How is a backend decision.

## UI notes
- No new screens. The app shows the existing messages: client "This request is no longer open." / "This worker is no longer available." (US-0077), worker "This job is no longer open." (bid form, E05) and "This bid can no longer be withdrawn." (My bids, E05).

## Out of scope
- Cancel racing a hire, bid or withdraw. **Carry to E07** (cancel is built there; it must get the same guarantee).
- Admin blocking a user during a hire (E10).

## Test notes
- API tests with real parallel requests against Testcontainers Postgres (not mocks), each race repeated in a loop; assert final database state as well as status codes.
- Seeded users: Ana +381600000201, Jelena +381600000102, Nikola +381600000103, Marko +381600000101 (bids on a test Electrical job in his coverage). Tests create their own jobs and bids so seeded data stays intact.
- Edge cases: three concurrent hires; hire + bid + withdraw together; a hire that loses should not leave anything half-written (bid count and statuses unchanged on the loser path); latency injected between read and save if the test harness allows.

## Open questions
- none

## Decisions
- 2026-12-23 (Q8, decided by the human): race outcomes in AC3-AC5 accepted: a bid racing a hire is created first and ends Rejected, or gets `409 job_not_open`; a withdraw and a hire of the same bid: whichever saves first wins, the other gets `409` (`job_not_open` for the withdraw, `bid_not_active` for the hire); no bid is ever left active on a job that is not Open.
- 2026-12-23 (Q7, decided by the human): no un-hire, so there is no "switch hire" race to cover.

## Dependencies
- Depends on US-0078 (the endpoint).

## API contract
No contract change; `POST /jobs/{id}/hire`, `POST /jobs/{id}/bids` and `DELETE /bids/{id}` serialize per job, losers get 409 job_not_open / bid_not_active.

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | | |
| AC2 | | |
| AC3 | | |
| AC4 | | |
| AC5 | | |

## Dev notes
