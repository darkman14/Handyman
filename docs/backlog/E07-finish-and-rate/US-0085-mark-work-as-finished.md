---
id: US-0085
title: Client or hired worker marks the work as finished
epic: E07
feature: F07.1
status: done
---

## Story
As a client or a hired worker, I want to mark the work as finished, so that the job is wrapped up and we can rate each other.

## Acceptance criteria
- **AC1** Given Ana hired Jelena (job Assigned), when Ana opens the request or Jelena opens the job, then each sees "Mark work as finished"; on any other job status, and for Nikola (rejected), the button is not there.
- **AC2** Given either of them taps it, then a dialog "Mark work as finished?" opens; "Not now" (or Escape / back) sends nothing; "Mark as finished" sends `POST /api/jobs/{id}/finish` once, also on a double tap.
- **AC3** Given Ana or Jelena confirms, when the API answers `200` with the job in the caller's own shape (status `done`), then their page shows "Finished" and no finish or cancel button; the other side sees the same after a refresh.
- **AC4** Given the job is Done, then Jelena still sees the full address and "Call Ana", and Ana still sees "Call Jelena".
- **AC5** Given the other side finished or cancelled first (`409 job_not_assigned`), then the page reloads and shows the current status with "This job was already updated."; given a network or 5xx error, then "Something went wrong. Try again." shows and the button stays.

## Business rules
- Either side marks an Assigned job as finished (workflow.md section 2, step 6 and Job lifecycle).
- Address and phones stay visible while Done (workflow.md section 2, Address visibility).

## UI notes
- Primary button "Mark work as finished" on the request page (client) and the worker job page. On the request page "Cancel request" stays secondary, so the two aren't confused.
- Dialog: "Mark work as finished?" / "You and Jelena will then rate each other. You can't undo this." (worker: "You and Ana ...") / "Mark as finished" / "Not now".
- Until US-0088 is in, the Done page has no rating section.

## Out of scope
- The rating form (US-0088), caller and state rules (US-0086), races (US-0087).
- Undo, confirmation by the other side, recording hours or the amount paid, notifying the other side (E08).

## Test notes
- Seeded users: Ana +381600000201, Jelena +381600000102, Nikola +381600000103, on a job the test posts and hires.
- Edge cases: finish before the arrival window starts (allowed); hired worker back to pending approval can finish; both pages open, one finishes, the other taps; dark mode and font scaling.
- After a finish both users are gated by `rating_pending`; clean up or use separate users so other tests don't fail.

## Open questions
- none

## Decisions
- 2026-12-26 (Q2, Q6, Q11, decided by the human): no undo and no confirmation by the other side; answer, codes and copy as written.

## Dependencies
- Uses US-0062, US-0080, US-0081. Don't release without US-0088 and US-0091 (see epic).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): AC3_Client_finish..., Rejected_bidder_and_stranger_get_404...; button is app-side | pass (us-0085 spec "AC1 Mark work as finished shows to Ana and the hired worker on an Assigned job only...") |
| AC2 | n/a (dialog is app-side); api: AC5_A_double_tap_on_finish_one_200_one_409 | pass (us-0085 spec "AC2 client: dialog ...", "AC2 worker: dialog names Ana ...", "while sending, a second tap is ignored") |
| AC3 | pass (api): AC3_Client_finish_answers_200..., AC3_Worker_finish_answers_200..., AC3_The_other_side_sees_done_after_a_client_finish / worker_finish | pass (us-0085 spec "AC3 client confirms ...", "AC3 worker confirms ...") |
| AC4 | pass (api): AC4_Done_job_keeps_full_address_and_phones_for_both_sides, AC4_The_finish_answer_itself_keeps_address_and_phone | pass (us-0085 spec "AC4 Done: the worker keeps the full address and Call Ana ...") |
| AC5 | pass (api): AC5_Finishing_again_is_409_job_not_assigned_for_both_sides, AC5_Finishing_a_cancelled_job..., AC5_A_closed_job...; network/5xx copy is app-side | pass (us-0085 spec "AC5 client: 409 ...", "AC5 worker: other side finished first ...", "AC5 a 5xx or a network failure ..."); BUG-0102 low (My bids label) |

## Dev notes
