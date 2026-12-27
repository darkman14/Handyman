---
id: US-0083
title: Client cancels an open request
epic: E07
feature: F07.1
status: done
---

## Story
As a client whose dishwasher started working again, I want to cancel my open request, so that workers stop spending time on it.

## Acceptance criteria
- **AC1** Given I am Ana on my Open request, with or without bids, when I tap "Cancel request", then a dialog "Cancel this request?" opens; "Keep request" (or Escape / back) closes it and sends nothing; "Cancel request" sends `POST /api/jobs/{id}/cancel` once, also on a double tap.
- **AC2** Given I confirm, when the API answers `200` with the updated job (status `cancelled`), then the page shows the banner "Request cancelled" and the status "Cancelled", with no Hire, Add photos or Cancel buttons, and My requests shows "Cancelled".
- **AC3** Given the request is cancelled, when an approved matching worker loads Open jobs, then it is gone; if they have no bid on it, opening its link gives `404 job_not_found`, and sending a bid from a form that was already open gives `409 job_not_open`.
- **AC4** Given Jelena and Nikola had active bids, when they open My bids, then the row reads "Job cancelled" without "Withdraw bid", and "Open job" shows the job as "Cancelled" with street only.
- **AC5** Given the job can't be cancelled any more (`409 job_not_cancellable`), then the page shows "This request can no longer be cancelled." and reloads; given a network or 5xx error, then "Something went wrong. Try again." shows and the button stays.

## Business rules
- The client can cancel an Open job (workflow.md section 2, Job lifecycle).
- Bid statuses don't change on cancel (E01, decided 2026-11-10).
- A cancelled job never owes a rating (workflow.md section 2, Rating gate counts only Done jobs).

## UI notes
- Request page: secondary (danger) button "Cancel request" below the bids, only on Open jobs here (Assigned is US-0084). Target 44x44.
- Dialog (existing `ConfirmDialog`): "Cancel this request?" / "Workers will no longer be able to bid on it. You can't undo this." / "Cancel request" / "Keep request".
- States: button loading while sending, Hire buttons disabled meanwhile; banner "Request cancelled"; errors as in AC5.

## Out of scope
- Cancelling after a hire (US-0084), caller and state rules (US-0086), races (US-0087).
- Cancel reason, reopening, deleting; notifying bidders (E08).

## Test notes
- Seeded users: Ana Marković +381600000201, Jelena +381600000102, Nikola +381600000103. Use a request created by the test; cancelling Ana's seeded job breaks other tests.
- Edge cases: no bids; only withdrawn bids; Escape and keyboard in the dialog; web reload after cancel; dark mode and font scaling; a client who owes a rating can still cancel.

## Open questions
- none

## Decisions
- 2026-12-26 (Q1, Q6, Q11, decided by the human): an Open request is cancelled only by its client, no reason asked; answer, codes and copy as written.

## Dependencies
- Uses the request page (US-0062) and My bids (US-0075).

## API contract
`POST /api/jobs/{id}/cancel` (no body) and `POST /api/jobs/{id}/finish` (no body, US-0085). Both answer `200` with the job in the caller's shape: `ClientJobResponse` for a client, `WorkerJobResponse` for a worker (same as `GET /api/jobs/{id}`). Cancel gives `status: "cancelled"`.

New optional field `cancelledBy` (`"client"` or `"worker"`) on both job shapes; the key is absent unless the job is cancelled and the caller may know. Client: always present once cancelled. Worker: only the hired worker; other bidders never get the key. Client page names the worker from the accepted bid ("Jelena cancelled this job."). Used by US-0084/US-0096; for an Open cancel it is `"client"`.

Cancel errors (problem+json `code`): 401; 403 `user_blocked`; 404 `profile_missing`; 403 `not_allowed` (admin, or a worker on a job they can see but may not cancel); 404 `job_not_found` (unknown, another client's job, or a worker who can't see it); 409 `job_not_cancellable` (Done, Closed or Cancelled). Takes the per-job lock first.

Finish errors: same 401/403/404 set (anyone not the client or hired worker: 404 `job_not_found`); 409 `job_not_assigned`.

Stubs: handlers throw `NotImplementedException` until build mode.

## QA results
App tests: frontend/e2e/us-0083-client-cancels-an-open-request.spec.ts (10 tests). Regression us-0062, 0063, 0075, 0077: 36 pass. No bugs.
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (API: Cancel_by_the_client_answers_the_cancelled_job_and_records_who, Cancel_works_without_bids, Cancelling_twice_gives_409_the_second_time) | pass (AC1 Cancel request opens ...) |
| AC2 | pass (Cancelled_job_is_shown_as_cancelled_to_the_client_on_get_and_in_the_list, My_bids_and_my_requests_report_the_cancelled_job) | pass (AC2 after confirming ...; AC2 no bids / withdrawn only; AC2 client who owes a rating) |
| AC3 | pass (After_cancel_a_matching_worker_without_a_bid_no_longer_sees_the_job_and_cannot_bid, After_cancel_hire_withdraw_and_new_bid_are_all_refused_with_job_not_open) | pass (AC3 matched worker without a bid ...) |
| AC4 | pass (After_cancel_a_bidder_sees_the_job_as_cancelled_without_the_address_or_cancelledBy_and_the_bid_keeps_its_status, My_bids_and_my_requests_report_the_cancelled_job) | pass (AC4 workers with active bids ...) |
| AC5 | pass (Cancel_returns_409_job_not_cancellable_for_finished_jobs) | pass (AC5 409 job_not_cancellable; AC5 5xx or network failure; gated loading test) |

## Dev notes
