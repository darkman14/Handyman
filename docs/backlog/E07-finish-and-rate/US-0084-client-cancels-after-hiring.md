---
id: US-0084
title: Client cancels after hiring a worker
epic: E07
feature: F07.1
status: done
---

## Story
As a client whose hired worker can't come after all, I want to cancel the job, so that I'm not stuck with it and my address is no longer shared.

## Acceptance criteria
- **AC1** Given Ana hired Jelena (job Assigned), when Ana taps "Cancel request", then the dialog text says Jelena will no longer see her address and phone number and to call first if Jelena is on the way; confirming answers `200` and the page shows "Request cancelled" and "Cancelled".
- **AC2** Given the job is now Cancelled, when Jelena loads `GET /api/jobs/{id}`, then the JSON has no house number, entrance, floor, apartment, address note, client name or phone keys, and her page shows "Cancelled", street only, and no "Call Ana".
- **AC3** Given the job is Cancelled, when Ana loads the request, then Jelena's bid carries no phone and there is no "Call Jelena"; Ana still sees her own full address.
- **AC4** Given the job is Cancelled, when the workers open My bids, then Jelena's accepted bid reads "Job cancelled" instead of "Hired", and Nikola's rejected bid still reads "Not selected".
- **AC5** Given the job was cancelled after the hire, when Ana posts a new request or Jelena bids on another job, then neither gets `rating_pending` because of it.

## Business rules
- The client can cancel an Assigned job (workflow.md section 2, Job lifecycle).
- Closed and Cancelled go back to street only, no phones (workflow.md section 2, Address visibility).
- No un-hire; cancelling is the only way out (E06 Q7), for the client here and for the hired worker in US-0096.

## UI notes
- Same button and flow as US-0083, now also on Assigned jobs. Dialog text: "Jelena will no longer see your address and phone number. If they are already on the way, call them first. You can't undo this."
- The "Your bid" badge on the worker job page follows the same label as My bids.
- The worker page must drop the address and Call button after a refresh, not keep cached values.

## Out of scope
- The hired worker cancelling and showing who cancelled (US-0096), no-show reports, hiring another bidder on the same job.
- Telling the worker about it (E08); until then they see it on refresh.

## Test notes
- Seeded users: Ana +381600000201, Jelena +381600000102, Nikola +381600000103, on a job the test posts, bids on and hires. Jelena owes a rating on a fresh seed, so insert her bid or rate first; for AC5 use a worker with no Done job, or Ivana's job already rated.
- Edge cases: Jelena's page open while Ana cancels, then refresh; every address field filled; raw JSON checked, not only the screen.

## Open questions
- none

## Decisions
- 2026-12-26 (Q1, Q10, Q11, decided by the human): the client and the hired worker can both cancel an Assigned job; a no-show is a cancel plus an admin report; the hired bid then reads "Job cancelled"; copy as written.

## Dependencies
- Depends on US-0083. Uses US-0081 and US-0082.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): US_0084 AC1_Cancel_after_hire_answers_200_cancelled_by_client | pass (us-0084 e2e: AC1 dialog text, Keep/Escape, double tap one POST; AC1 API answers 200 cancelled) |
| AC2 | pass (api): AC2_The_hired_worker_gets_street_only_and_no_client_keys_after_the_client_cancels; US_0084_0096_QaAdversarialTests.Cancelled_by_the_worker_the_rejected_bidder_json_has_no_client_keys_or_phones | pass (us-0084 e2e: AC2 Jelena JSON and page, refresh drops cached address and phone) |
| AC3 | pass (api): AC3_The_client_sees_no_worker_phone_but_keeps_the_full_address | pass (us-0084 e2e: AC3 Ana, no phone, no Call Jelena, own address kept) |
| AC4 | pass (api): AC4_My_bids_shows_the_hired_bid_accepted_on_a_cancelled_job_and_the_rejected_one_rejected (status stays accepted, jobStatus cancelled; label is app) | pass (us-0084 e2e: AC4 My bids Job cancelled / Not selected) |
| AC5 | pass (api): AC5_Neither_side_owes_a_rating_for_a_job_cancelled_after_the_hire; A_cancelled_assigned_job_creates_no_rating_obligation_for_either_side | pass (us-0084 e2e: AC5 new request and bid elsewhere, no rating_pending) |

## Dev notes
