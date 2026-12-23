---
id: US-0077
title: Client hires a worker from the request page
epic: E06
feature: F06.1
status: in-qa
---

## Story
As a client with a broken dishwasher and two offers, I want to compare the bids and hire one worker with a tap, so that someone is booked to come and fix it.

## Acceptance criteria
- **AC1** Given I am Ana on my Open dishwasher request with active bids from Jelena and Nikola, when I open the request page, then each active bid card shows the existing comparison (name, rating or no ratings, arrival window with both dates when the ends fall on different days, diagnostic fee, hourly rate, note, sent time) and a "Hire Jelena" / "Hire Nikola" button.
- **AC2** Given the request page, when I tap "Hire Jelena", then a dialog "Hire Jelena?" asks to confirm; "Not now" (or Escape / back) closes it and sends nothing; "Hire" sends `POST /api/jobs/{id}/hire` with Jelena's bid id once (a double tap sends one request).
- **AC3** Given the hire answers `200` with the updated job, then the page shows the banner "You hired Jelena.", the status "Worker hired", Jelena's card "Hired", Nikola's card "Not selected", no hire buttons, and My requests shows the job as "Worker hired" with the same bid count.
- **AC4** Given the job is no longer Open when I tap "Hire" (another device hired, `409 job_not_open`), then the page shows "This request is no longer open." and reloads; given the worker withdrew the bid meanwhile (`409 bid_not_active` or `404 bid_not_found`), it shows "This worker is no longer available." and reloads, the bid disappears and the other hire buttons stay.
- **AC5** Given a job that is not Open (Assigned, Done, Closed, Cancelled) or an Open job without bids, when the page loads, then no hire button is shown; given a network or 5xx error on hire, the dialog closes, "Something went wrong. Try again." is shown and the buttons stay.

## Business rules
- Client can hire while the job is Open (workflow.md section 2, Job lifecycle; step 5 "compares bids, with each worker's rating, and hires one").
- After the hire the job is Assigned, the hired bid Accepted, other active bids Rejected (workflow.md section 2; `Job.Hire`).
- Bids shown to the client never carry the worker's phone (workflow.md section 2); the hired worker's phone is added by US-0082 (E06 Q1).
- No un-hire (E06 Q7).
- Withdrawn bids are never shown to the client (E04 Q9).

## UI notes
- Request page (existing `RequestDetailScreen`), bids section: primary button "Hire <first name>" at the bottom of each active bid card on an Open job; accessible label "Hire <name>, arrives <window>". Target 44x44.
- Dialog (existing `ConfirmDialog`): title "Hire Jelena?", text "Jelena will see your full address and phone number. The other workers will see they weren't selected.", buttons "Hire" / "Not now".
- States: "Hire" button loading while sending, other hire buttons disabled; success banner "You hired Jelena."; errors as in AC4/AC5. Copy follows workflow.md section 8 ("Hire Jelena").
- Strings in `src/i18n/en.ts` (`requests.detail` group).

## Out of scope
- API rules and codes (US-0078), races (US-0079), hired worker phone for the client (US-0082).
- Sorting or shortlisting bids, un-hiring (not in the MVP, E06 Q7), cancelling (E07), notifying workers (E08).

## Test notes
- Seeded users: Ana Marković +381600000201 (Open job, bids from Jelena +381600000102 and Nikola +381600000103). Hiring changes seeded data: tests should post their own job and bids where they can, or reset.
- Edge cases: double tap "Hire"; two browser tabs hiring different workers (second sees "This request is no longer open."); Nikola withdraws while Ana's dialog is open; long worker names in the button and dialog; overnight window shown with both dates; dark mode; font scaling on the button; web reload after hire still shows "Worker hired".

## Open questions
- none

## Decisions
- 2026-12-23 (Q5, decided by the human): hire answers `200` with the updated job in the client shape of `GET /api/jobs/{id}`; the app shows it without a second load.
- 2026-12-23 (Q7, decided by the human): no un-hire or switching bidders; the only way out is cancelling the job (E07).
- 2026-12-23 (Q9, decided by the human): copy as in UI notes: "Hire <first name>", "Hire Jelena?", "Jelena will see your full address and phone number. The other workers will see they weren't selected.", "Hire" / "Not now", "You hired Jelena.", "This request is no longer open.", "This worker is no longer available.".
- 2026-12-23 (Q1, decided by the human): the hired card gets Jelena's phone and "Call Jelena" in US-0082, not here.

## Dependencies
- Depends on US-0078 (the endpoint). Uses the existing request page (US-0062).

## API contract
`POST /api/jobs/{id}/hire`, body `{ bidId }`, `200` `ClientJobResponse` (status `assigned`; hired bid `accepted` with `workerPhone`, other active bids `rejected`). Errors: 400 validation_failed (bidId), 401, 403 user_blocked/not_allowed, 404 profile_missing/job_not_found/bid_not_found, 409 job_not_open/bid_not_active.

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): bid cards data in GET /jobs/{id}; HireTests.Hire_answer_has_the_hired_workers_phone_only_on_the_accepted_bid | pass: us-0077 "AC1 each active bid card shows the comparison and a Hire <first name> button" (also phone width, dark mode) |
| AC2 | n/a (UI dialog); api: hire sent once, double hire = one 200 (HireTests.Hiring_the_same_bid_twice_at_once..., QaAdversarialTests.Many_concurrent_hires_of_the_same_job_by_double_taps...) | pass: us-0077 "AC2 dialog asks first; Not now and Escape send nothing; Hire sends one POST ... double tap" (keyboard, focus stays in the dialog) |
| AC3 | pass (api): HireTests.Hire_assigns_the_job_accepts_one_bid_rejects_the_others..., HireTests.My_jobs_after_a_hire_shows_assigned_with_the_same_bid_count_and_no_worker_phone, QaAdversarialTests.The_hire_answer_is_the_same_job_the_next_page_load_returns | pass: us-0077 "AC3 after the hire: banner, Worker hired, Hired / Not selected ... reload keeps it" |
| AC4 | pass (api): 409 job_not_open / bid_not_active / 404 bid_not_found codes: HireTests.Hire_on_a_job_that_is_not_open..., HireTests.Hire_a_withdrawn_bid..., QaAdversarialTests.A_second_hire_after_a_withdraw_wins... | pass: us-0077 "AC4 another device hired first", "AC4 the worker withdrew meanwhile", "AC4 a 404 bid_not_found answer" |
| AC5 | pass (api): HireTests.Hire_on_a_job_that_is_not_open_is_409...; hire gives no 5xx for hostile input (QaAdversarialTests.Hire_with_hostile_bodies...) | pass: us-0077 "AC5 no hire button on Assigned, Done, Closed, Cancelled ...", "AC5 a 5xx on hire ...", "AC5 a network failure on hire ..." |

## Dev notes
