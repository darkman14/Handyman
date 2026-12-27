---
id: US-0096
title: Hired worker cancels a job they can't do
epic: E07
feature: F07.1
status: ready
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
| AC1 | | |
| AC2 | | |
| AC3 | | |
| AC4 | | |
| AC5 | | |

## Dev notes
