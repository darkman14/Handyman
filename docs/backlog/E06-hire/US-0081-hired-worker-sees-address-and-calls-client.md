---
id: US-0081
title: Hired worker sees the full address and calls the client
epic: E06
feature: F06.2
status: in-qa
---

## Story
As a worker who was just hired, I want the exact address and a button to call the client, so that I can find the right door and agree on the details before I drive over.

## Acceptance criteria
- **AC1** Given Ana hired Jelena (job Assigned), when Jelena opens the job from My bids ("Hired" row, "Open job"), then the page shows street and house number, the entrance / floor / apartment line (only the parts that exist), "neighborhood, municipality", the address note, "Client: Ana Marković" with the phone `+381 60 000 0201`, and a "Call Ana" button; `GET /api/jobs/{id}` contains these fields.
- **AC2** Given the hired worker's page, when Jelena taps "Call Ana", then the phone's dialer opens with Ana's number (iOS, Android); on web the button is a `tel:` link and the number is shown as selectable text.
- **AC3** Given Nikola's bid was rejected (or withdrawn), when he opens the same job, then he sees street and "neighborhood, municipality" only, "Your bid" with "Not selected" (or "Withdrawn"), and the raw JSON has no house number, entrance, floor, apartment, address note, client name or phone keys.
- **AC4** Given the job is Done, Jelena still gets the full address, client name and phone (badge "Finished"); given it is Closed or Cancelled, she gets street only and no client name or phone keys, like any bidder.
- **AC5** Given Jelena is hired, when `GET /api/bids/mine` and `GET /api/jobs/open` are inspected, then neither contains a house number, entrance, floor, apartment, address note, client name or phone (the full address is only on the job page); Ana's `GET /api/jobs/mine` and `GET /api/jobs/{id}` never contain Nikola's phone.

## Business rules
- The hired worker also gets house number, entrance, floor, apartment, address note and the client's phone (workflow.md section 2, Address visibility and Job lifecycle "Assigned").
- Response DTO chosen per role; hidden fields never serialized (workflow.md section 2).
- The hired worker also sees the client's name (E06 Q3); full address, name and phone only while Assigned or Done (E06 Q2); both decided 2026-12-23.

## UI notes
- Worker job page (US-0080) for the hired worker: "Address" section with full address; "Client" section with name, phone, primary button "Call <first name>" (accessible label "Call <name>, <phone>"), 44x44 target. Phone shown in readable groups ("+381 60 000 0201").
- Status badge "Worker hired" stays the client's wording; for the hired worker on an Assigned job the badge reads "You're hired" (Done: "Finished"). "Your bid" shows "Hired".
- Dialer opening goes through a `src/lib` helper with `.native.ts` / `.web.ts` versions (platform rule); if the device can't place calls, the number stays visible.
- Strings in `src/i18n/en.ts`.

## Out of scope
- Client calling the worker (US-0082).
- Finish button (E07); notification "You were hired" (E08); maps or directions.

## Test notes
- Seeded users: Ana +381600000201 hires Jelena +381600000102 on a test job (seeded job fills every address field, so all fields are checked), Nikola +381600000103 rejected, a test-inserted withdrawn bidder; Ivana's Done job with Jelena (+381600000203) for AC4 Done.
- Edge cases: job with no entrance/floor/apartment/note shows no empty line; long address note wraps; Closed and Cancelled jobs inserted by the test; Jelena later blocked (403 user_blocked); client blocked after the hire: same 404 as any blocked client's job (E06 Q6 rule; what admin blocking does to Assigned jobs is E10); dark mode and font scaling on the Call button.

## Open questions
- none

## Decisions
- 2026-12-23 (Q2, decided by the human): full address, client name and phone are shown while the job is Assigned or Done; Closed and Cancelled fall back to street only (AC4).
- 2026-12-23 (Q3, decided by the human): the hired worker sees the client's name and phone (AC1).
- 2026-12-23 (Q4, decided by the human): My bids rows stay street only; the full address is only on the job page (AC5).
- 2026-12-23 (Q9, decided by the human): copy "Call <first name>" and the worker badge "You're hired" (Assigned) accepted.

## Dependencies
- Depends on US-0080 (worker job page) and US-0078 (a hire exists).

## API contract
Same endpoint. Only for the hired worker while the job is Assigned or Done, `WorkerJobResponse` also has houseNumber, entrance, floor, apartment, addressNote (empty ones omitted) and `client { name, phone }`. Otherwise these keys are not serialized at all.

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass: HireTests.Hired_worker_sees_the_full_address_and_the_clients_name_and_phone, HireTests.Hired_worker_page_omits_empty_address_parts, QaAdversarialTests.The_hired_workers_page_has_exactly_the_documented_keys_and_no_client_id | pass: us-0081 "AC1 Jelena opens the hired job from My bids ...", "AC1 a job with no entrance, floor, apartment or note shows no empty line", "flow: ... opened again after the hire" |
| AC2 | n/a (dialer, app) | pass on web: us-0081 "AC2 Call Ana on web: the page stays, the number stays visible and selectable, no error". The web Call button is a <button> that sets location.href = tel:, not an anchor (observation). Real dialer on iOS/Android: human |
| AC3 | pass: HireTests.Rejected_and_withdrawn_bidders_see_street_only_and_no_client_data, QaAdversarialTests.A_rejected_bidder_never_sees_more_than_the_street_on_any_job_status | pass: us-0081 "AC3 a rejected and a withdrawn bidder see street and neighborhood only ..." |
| AC4 | pass: HireTests.Hired_worker_keeps_the_address_on_a_done_job_and_loses_it_on_closed_or_cancelled | pass: us-0081 "AC4 Done: Jelena keeps the full address ...; Closed and Cancelled fall back to street only" |
| AC5 | pass: HireTests.Other_worker_lists_never_carry_the_address_of_a_hired_job, QaAdversarialTests.Open_jobs_and_my_bids_never_leak_for_any_job_status_even_for_the_hired_worker, HireTests.Clients_job_page_and_list_never_carry_the_rejected_workers_phone | pass: us-0081 "AC5 My bids and Open jobs never carry the address or phones ..." |

## Dev notes
