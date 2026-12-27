---
id: US-0083
title: Client cancels an open request
epic: E07
feature: F07.1
status: ready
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
