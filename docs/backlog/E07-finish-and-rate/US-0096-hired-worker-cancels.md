---
id: US-0096
title: Hired worker cancels a job they can't do
epic: E07
feature: F07.1
status: done
---

## Story
As a hired worker whose van broke down, I want to cancel the job, so that the client knows I'm not coming and can look for someone else.

## Acceptance criteria
- **AC1** Given Ana hired Jelena (job Assigned), when Jelena opens the job page, then she sees "Cancel job"; the button is not there on any other status or for workers who weren't hired. Tapping it opens a dialog; "Keep job" (or Escape / back) sends nothing; "Cancel job" sends `POST /api/jobs/{id}/cancel` once, also on a double tap.
- **AC2** Given Jelena confirms, when the API answers `200` with the job in the worker shape (status `cancelled`), then her page shows "Cancelled" and "You cancelled this job.", street only and no "Call Ana", and My bids reads "Job cancelled".
- **AC3** Given Jelena cancelled, when Ana loads the request, then it shows "Cancelled" and "Jelena cancelled this job.", without Jelena's phone, and My requests shows "Cancelled". Neither Ana nor Jelena owes a rating for it.
- **AC4** Given Ana cancelled an Assigned job instead, then Ana sees "You cancelled this request." and Jelena sees "The client cancelled this job." Nikola (rejected) sees only "Cancelled", and his JSON doesn't say who cancelled.
- **AC5** Given the client finished or cancelled first (`409 job_not_cancellable`), then the page shows "This job can no longer be cancelled." and reloads; given a network or 5xx error, then "Something went wrong. Try again." shows and the button stays.

## Business rules
- The hired worker can cancel an Assigned job; an Open job only the client can cancel (E07 Q1, decided 2026-12-26).
- Cancelled goes back to street only, no phones, no client name (workflow.md section 2, Address visibility).
- Bid statuses don't change (E01, decided 2026-11-10); the hired bid reads "Job cancelled" (E07 Q10).

## UI notes
- Worker job page: secondary (danger) button "Cancel job" below "Mark work as finished".
- Dialog: "Cancel this job?" / "Ana will see that you cancelled and will have to find someone else. If you were on your way, call them first. You can't undo this." / "Cancel job" / "Keep job".
- The line saying who cancelled sits under the status badge on both pages.

## Out of scope
- Reopening the job for the other bidders, reasons, penalties, cancel counts on a profile (Q13).
- Telling the client straight away (E08); until then they see it on refresh.
- Caller and state rules (US-0086), races (US-0087).

## Test notes
- Seeded users: Ana +381600000201, Jelena +381600000102, Nikola +381600000103, on a job the test posts, bids on and hires.
- Edge cases: Ana's page open while Jelena cancels, then refresh; Jelena pending approval again can cancel; Jelena can't bid on the cancelled job again; raw JSON of all three users checked.

## Open questions
- Epic Q13 (the job is cancelled for good; no reason or penalty).

## Decisions
- 2026-12-26 (Q1, decided by the human): anyone involved can cancel.

## Dependencies
- Depends on US-0084. Uses US-0081.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): AC1_Only_the_hired_worker_may_cancel_other_workers_get_403_or_404_and_nothing_changes; blocked, 401, race tests in US_0084_0096_QaAdversarialTests (button and dialog are app) | pass (us-0096 e2e: AC1 button only for the hired worker on Assigned; AC1 dialog, Keep/Escape, double tap one POST) |
| AC2 | pass (api): AC2_Cancel_by_the_hired_worker_answers_the_worker_shape_cancelled_street_only; AC2_My_bids_shows_the_accepted_bid_on_a_cancelled_job; The_cancel_answer_to_the_worker_and_the_later_GET_have_the_same_keys | pass (us-0096 e2e: AC2 200 worker shape, You cancelled this job., My bids Job cancelled) |
| AC3 | pass (api): AC3_The_client_sees_cancelled_by_worker_without_the_worker_phone_and_keeps_the_address; AC3_Nobody_owes_a_rating_after_the_worker_cancels | pass (us-0096 e2e: AC3 Ana sees Jelena cancelled this job., no phone, My requests Cancelled, no ratings) |
| AC4 | pass (api): AC4_Each_side_sees_who_cancelled_and_the_rejected_bidder_does_not | pass (us-0096 e2e: AC4 You cancelled this request. / The client cancelled this job. / Nikola only Cancelled) |
| AC5 | pass (api): AC5_Cancel_by_the_hired_worker_gives_409_job_not_cancellable_when_the_job_is_no_longer_Assigned; AC5_Cancel_after_the_client_cancelled_gives_409; Client_and_hired_worker_cancelling_at_once_one_wins_one_gets_409 (finish endpoint is still a stub, so a cancel-vs-finish race is untestable; 5xx text is app) | pass (us-0096 e2e: AC5 409 message and reload; AC5 5xx and network error, button stays) |

## Dev notes
