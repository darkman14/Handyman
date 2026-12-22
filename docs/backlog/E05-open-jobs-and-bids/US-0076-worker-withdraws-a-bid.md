---
id: US-0076
title: Worker withdraws a bid
epic: E05
feature: F05.3
status: in-progress
---

## Story
As a worker whose week just filled up, I want to withdraw a bid on a job that is still open, so that the client doesn't wait for me or hire me when I can't come.

## Acceptance criteria
- **AC1** Given I am Nikola with an active bid on Ana's Open job, when I tap "Withdraw bid" in My bids and confirm "Withdraw", then `DELETE /api/bids/{id}` answers `204`, the row shows "Withdrawn" and the app shows "Bid withdrawn". Tapping "Keep bid" sends nothing.
- **AC2** Given my bid was withdrawn, when Ana opens My requests and the request page, then my bid is gone and the count drops by one (withdrawn never returned or counted, E04 Q9). The job does not come back in my Open jobs, and `POST /api/jobs/{id}/bids` on it answers `409 already_bid`.
- **AC3** Given my bid is on a job that is no longer Open (Assigned, Done, Closed, Cancelled), when I call `DELETE /api/bids/{id}`, then the answer is `409 job_not_open` (job state checked first) and nothing changes. Given the job is Open but my bid is already withdrawn, the answer is `409 bid_not_active`. The app shows "This bid can no longer be withdrawn." and no "Withdraw bid" button on such rows.
- **AC4** Given a bid id that doesn't exist or belongs to another worker, when I call `DELETE /api/bids/{id}`, then the answer is `404 bid_not_found` and the other worker's bid is unchanged.
- **AC5** Given a pending worker or a worker who owes a rating (Jelena) with an active bid on an Open job, when they withdraw, then it succeeds (`204`); withdrawing is neither approval- nor rating-gated.

## Business rules
- `DELETE /bids/{id}`: withdraw while the job is Open (workflow.md section 4); a worker can withdraw in Open (workflow.md section 2, Job lifecycle).
- Withdrawn bids are hidden from the client and not counted (E04 Q9) and still block rebidding (E01 decision 2026-11-10).
- Only active bids on Open jobs can be withdrawn; codes per decision Q5 (`bid_not_found` follows the `<thing>_not_found` rule; `bid_not_active` already exists in the domain).

## UI notes
- "Withdraw bid" (secondary/destructive button) on My bids rows that are active on an Open job only.
- Confirm dialog: title "Withdraw your bid?", text "The client won't see it any more, and you can't send another bid for this job.", buttons "Withdraw" / "Keep bid". Escape and back close it (as "Keep bid").
- States: button loading while sending; success banner "Bid withdrawn"; error "Something went wrong. Try again."; 409 message "This bid can no longer be withdrawn." then the list refreshes.

## Out of scope
- Editing a bid, undoing a withdrawal, bidding again (not allowed).
- Notifying the client (E08).

## Test notes
- Seeded users: Nikola Đorđević +381600000103 (active bid on Ana's job; the test restores nothing it can't, so prefer bids created by the test), Ana Marković +381600000201 to check the client side, Jelena +381600000102 (gated, AC5), Stefan +381600000104 or a re-pending worker for AC5 with a test-inserted bid, Marko +381600000101 for the other-worker 404.
- Edge cases: withdraw twice quickly (one 204, one 409 bid_not_active); withdraw racing with a hire (E06 will test; here: withdraw on a job that turned Assigned = 409 job_not_open); bid id not a GUID (404); client calling DELETE (403 not_allowed, US-0071); Ana's bid count "2 bids" → "1 bid".

## Open questions
- none

## Decisions
- 2026-12-21 (Q5, decided by the human): withdraw answers `204` on success; `404 bid_not_found` for an unknown bid or another worker's bid; `409 job_not_open` when the job is no longer Open (job state checked first); `409 bid_not_active` when the job is Open but the bid is not active. The tech lead adds `bid_not_active` to the workflow.md section 4 error list.
- 2026-12-21 (Q1, decided by the human): pending and re-pending workers may withdraw; withdrawing is not rating-gated (AC5).

## Dependencies
- Depends on US-0075 (My bids rows). Client side uses existing E04 views (US-0057, US-0062).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Withdraw_is_204...; live 204) | pass (us-0076 spec: "AC1 Withdraw bid asks first; Keep bid and Escape send nothing; Withdraw sends DELETE 204, shows \"Withdrawn\" and \"Bid withdrawn\""; "AC1 keyboard only ..."; "a failed withdraw shows the error and keeps the button; a double tap on Withdraw sends one request") |
| AC2 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Withdraw_is_204_the_client_no_longer_sees_the_bid..., US_0069_to_0076_QaAdversarialTests.Withdrawn_bid_stays_in_my_bids_as_withdrawn...; live bidCount 1 to 0, rebid 409 already_bid) | pass (us-0076 spec: "AC2 the client no longer sees the withdrawn bid and the count drops; the job stays out of Open jobs; a new bid is 409 already_bid") |
| AC3 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Withdraw_on_a_job_that_is_not_open_is_409_job_not_open_first..., US_0069_to_0076_OpenJobsAndBidsTests.Only_an_active_bid_can_be_withdrawn, US_0069_to_0076_QaAdversarialTests.Withdraw_on_a_closed_job...) | pass (us-0076 spec: "AC3 no button on Assigned, Cancelled or Withdrawn rows; DELETE is 409 job_not_open / bid_not_active; a stale button shows \"This bid can no longer be withdrawn.\"") |
| AC4 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Unknown_malformed_or_another_workers_bid_is_404..., US_0069_to_0076_QaAdversarialTests.Bid_ids_in_odd_shapes...; live Nikola and Stefan on Marko's bid 404) | pass (us-0076 spec: "AC4 an unknown, malformed or another worker's bid is 404 bid_not_found and stays unchanged") |
| AC5 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Pending_worker_can_still_list_my_bids_and_withdraw, US_0069_to_0076_OpenJobsAndBidsTests.A_gated_worker_can_still_list...) | pass in the app for a pending worker (us-0076 spec: "AC5 a pending worker can withdraw an active bid in the app") and for a gated worker (us-0074 spec AC5) |

## Dev notes
