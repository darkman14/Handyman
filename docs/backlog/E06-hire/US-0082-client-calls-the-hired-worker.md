---
id: US-0082
title: Client sees the hired worker's phone and can call them
epic: E06
feature: F06.1
status: in-qa
---

## Story
As a client who just hired a worker, I want the worker's phone number and a call button, so that I can tell them about the parking or ask when they will arrive.

## Acceptance criteria
- **AC1** Given Ana hired Jelena (job Assigned), when Ana opens the request page, then Jelena's "Hired" card shows her phone `+381 60 000 0102` and a "Call Jelena" button; `GET /api/jobs/{id}` carries the phone on the accepted bid only.
- **AC2** Given the hired card, when Ana taps "Call Jelena", then the dialer opens with Jelena's number (iOS, Android); on web it is a `tel:` link and the number is selectable text.
- **AC3** Given any active or rejected bid, when the raw JSON of `GET /api/jobs/{id}` or `GET /api/jobs/mine` is inspected, then it has no worker phone key; `GET /api/jobs/mine` has no phone at all, also for the accepted bid.
- **AC4** Given the job is Done, the phone and "Call Jelena" are still shown; given Closed or Cancelled, the card shows no phone or call button and the JSON has no phone key.

## Business rules
- Bids shown to the client carry the worker's name and rating, never the worker's phone (workflow.md section 2), except the hired worker's phone on the accepted bid while Assigned or Done (E06 Q1, Q2, decided 2026-12-23; the tech lead updates workflow.md section 2).

## UI notes
- Existing request page bid card for the accepted bid: phone line and primary "Call <first name>" button (accessible label "Call <name>, <phone>"), same `src/lib` dialer helper as US-0081.
- Strings in `src/i18n/en.ts`.

## Out of scope
- Phone in My requests list; phone of not-hired workers; in-app chat (out of MVP scope).

## Test notes
- Seeded users: Ana +381600000201 hires Jelena +381600000102 on a test job; Nikola +381600000103 rejected (no phone); Ivana +381600000203 Done job with Jelena for AC4.
- Edge cases: phone formatting; Jelena blocked after the hire (her bid hidden from Ana per the blocked rule, so no phone either); dark mode.

## Open questions
- none

## Decisions
- 2026-12-23 (Q1, decided by the human): the client gets the hired worker's phone and "Call <first name>" on the accepted bid only, on the request page only (`GET /api/jobs/{id}`, never `GET /api/jobs/mine`). The tech lead updates workflow.md section 2.
- 2026-12-23 (Q2, decided by the human): shown while the job is Assigned or Done; not on Closed or Cancelled jobs (AC4).
- 2026-12-23 (Q9, decided by the human): copy "Call <first name>" accepted.

## Dependencies
- Depends on US-0077 and US-0081 (dialer helper).

## API contract
`ClientBidResponse.workerPhone` (E.164) only on the accepted bid of `GET /api/jobs/{id}` and the hire answer while the job is Assigned or Done; the key is absent elsewhere, never in `GET /api/jobs/mine`.

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass: HireTests.Job_page_shows_the_hired_workers_phone_on_the_accepted_bid_only_while_assigned_or_done | pass: us-0082 "AC1 right after the hire and after a reload: the Hired card shows +381 60 000 0102 and Call Jelena ..." |
| AC2 | n/a (dialer, app) | pass on web: us-0082 "AC2 Call Jelena on web: the page stays, the number is still visible and selectable, no error". Real dialer on iOS/Android: human |
| AC3 | pass: HireTests.Job_page_of_an_open_job_has_no_worker_phone_and_my_jobs_never_has_one, QaAdversarialTests.My_jobs_never_has_a_worker_phone_on_any_job_status | pass: us-0082 "AC3 no phone key on active or rejected bids, and none anywhere in GET /api/jobs/mine" |
| AC4 | pass: HireTests.Job_page_shows_the_hired_workers_phone_... (Done yes, Closed/Cancelled no key), QaAdversarialTests.My_jobs_never_has_a_worker_phone_on_any_job_status | pass: us-0082 "AC4 Done keeps the phone and Call Jelena; Closed and Cancelled show no phone ..." |

## Dev notes
