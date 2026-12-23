---
id: US-0072
title: Worker sends a bid on an open job
epic: E05
feature: F05.2
status: done
---

## Story
As a worker who found a job worth the drive, I want to send the client when I can come and what I charge, so that the client can compare me with others and hire me.

## Acceptance criteria
- **AC1** Given I am Marko and Milan's electrical job is in my Open jobs, when I tap it, then the bid form shows the job summary (number, title, description, trade, neighborhood, street) and the fields "From date", "From time", "To date", "To time" (device local time), "Diagnostic fee (RSD)", "Hourly rate (RSD)" and "Note (optional)", with "Send bid"; when I pick a "From date", the "To date" takes the same date until I change it myself.
- **AC2** Given a valid bid (from tomorrow 10:00 to tomorrow 12:00 local time, diagnostic fee 1500, hourly rate 2500, note "I bring spare switches"), when I tap "Send bid", then the app sends both ends as UTC instants and `POST /api/jobs/{id}/bids` answers `201` with the bid in the My bids item shape (decision Q7: bid id, status active, window start and end in UTC, fees, note, created time; job number, title, trade, neighborhood with municipality, street, job status). The app returns to my home with "Bid sent"; the job is gone from Open jobs and appears at the top of My bids.
- **AC3** Given Marko's bid was sent, when Milan opens My requests and the request page, then he sees "1 bid" and Marko's bid with name, rating, window in Milan's device local time (both dates when the ends are on different days), fees and note, and no phone (existing E04 views, `GET /api/jobs/mine`, `GET /api/jobs/{id}`).
- **AC4** Given the `201` answer, when its raw JSON is inspected, then it contains no house number, entrance, floor, apartment, address note, client phone or worker phone.
- **AC5** Given a field is missing or invalid on the form (a date or time missing, "To" date and time not after "From" date and time, e.g. from 23:00 to 01:00 on the same date, empty fee, non-numeric fee), when I tap "Send bid", then the app shows the message next to the field and sends nothing; a server `400 validation_failed` is shown on the named fields the same way, and everything I typed is kept. Exact limits: US-0073.
- **AC6** Given I pick "From" today 23:00 and change "To date" to tomorrow with "To time" 01:00 (local time), when I tap "Send bid", then the bid is accepted (`201`, a 2-hour window whose UTC end is on the next day) and My bids shows it with both dates.

## Business rules
- The worker sends one bid: arrival window, diagnostic fee (RSD), hourly rate (RSD), optional note (workflow.md section 2, step 4).
- Arrival window = start and end, each with its own date and time; the app works in device local time, the API and database keep UTC instants (app converts on send and on display); end after start, so an overnight window is allowed (E01 decision 2026-11-10; decision 2026-12-22). Money is whole RSD.
- The client sees bids with the worker's name and rating, never the phone (workflow.md section 2).
- Bid responses never contain the full address (workflow.md section 7, slice 5 tests).
- Who may bid: US-0071; rules and refusals: US-0073; rating gate: US-0074.

## UI notes
- Route opened from an Open jobs row. Job summary at the top (read only), then the form (`react-hook-form` + `zod`). Window as two rows: "From" (date + time) and "To" (date + time), pickers in device local time (Europe/Belgrade in the pilot); the app converts each end to a UTC instant on send and back to local time on display. "To date" defaults to "From date" and follows it until the worker changes "To date"; for an overnight window the worker moves "To date" to the next day. Fee fields numeric keyboard, whole dinars, shown with "RSD".
- Field messages: "Pick a start date", "Pick a start time", "Pick an end date", "Pick an end time", "The end must be after the start", "Enter the diagnostic fee", "Enter the hourly rate" (more in US-0073).
- States: submitting (button loading, form disabled), success (home with banner "Bid sent"), server error "Something went wrong. Try again." near the button, values kept.
- Direct load or reload of the bid route (web, shared link): go back to Open jobs, no error page (decision Q3).
- Strings in `src/i18n/en.ts` (`bids` group).

## Out of scope
- Editing a bid; photos and job detail for workers (E06, decisions Q2/Q3); notifying the client (E08); hiring (E06).

## Test notes
- Seeded users: Marko Jovanović +381600000101 bids on Milan Kostić's job (+381600000202). Each test run bids only once per job, so API tests post their own jobs for Milan or a test client.
- Edge cases: window crossing midnight with "To date" moved to the next day (accepted, AC6); 23:00 to 01:00 with both dates the same (refused, "The end must be after the start"); changing "From date" after "To date" was changed by hand (To date not overwritten); window crossing a DST change (late March / late October, length counted in real hours); a device in another time zone (UTC stored correctly, shown back in that zone); fee 0 for diagnostic (allowed, decision Q4); reloading the bid page on web returns to Open jobs; note with emoji and Serbian letters (č, ć, đ, š, ž); note of only spaces is stored as no note; double tap on "Send bid" sends one request (second refusal is US-0073); dark mode and large font.

## Open questions
- none

## Decisions
- 2026-12-21 (Q3, decided by the human): no worker job detail in E05. The bid route opened directly (web reload, shared link) goes back to Open jobs; worker job detail with photos comes in E06.
- 2026-12-23: Q3 superseded by E06 Q6 (decided by the human): the worker job page and the bid route load from their URL (US-0080).
- 2026-12-21 (Q7, decided by the human): `POST /jobs/{id}/bids` answers `201` with the bid in the My bids item shape (US-0075).
- 2026-12-21 (Q4, decided by the human): field limits in US-0073; diagnostic fee 0 is allowed.
- 2026-12-22 (decided by the human): the arrival window is entered with its own date and time for the start and for the end, so "23:00 today to 01:00 tomorrow" is possible; "23:00 to 01:00 on the same day" is an end before the start and is refused. Dates and times in the app are device local time; the API and database keep UTC instants (the app converts on send and on display). "To date" defaults to "From date"; the worker changes it for an overnight window. Limits unchanged (US-0073).

## Dependencies
- Depends on US-0069 (Open jobs list). Shows up in E04 views (US-0057, US-0062) with no change there.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | n/a for the API (job summary comes from the open-jobs item, US-0069 AC4) | pass (us-0072 spec: "AC1 the form shows the job summary and the From/To date and time fields; To date follows From date until changed by hand") |
| AC2 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Valid_bid_is_201_with_the_my_bids_shape..., live 201) | pass (us-0072 spec: "AC2 a valid bid sends UTC instants, answers 201, returns home with \"Bid sent\"; the job leaves Open jobs and tops My bids") |
| AC3 | pass (US_0069_to_0076_OpenJobsAndBidsTests.The_client_sees_the_new_bid_in_my_requests_without_a_phone; live /jobs/mine and /jobs/{id} show name and no phone; US_0069_to_0076_QaAdversarialTests.No_worker_response_leaks...) | pass (us-0072 spec: "AC3 the client sees \"1 bid\" in My requests and Marko on the request page without a phone") |
| AC4 | pass (US_0069_to_0076_QaAdversarialTests.No_worker_response_leaks_address_beyond_street..., live raw 201 searched for address markers and phones) | pass (us-0072 spec: "AC4 the raw 201 answer has no house number, entrance, floor, apartment, address note or phone") |
| AC5 | pass for the API part: server 400 names the fields (US_0069_to_0076_OpenJobsAndBidsTests.Invalid_bodies_are_400..., US_0069_to_0076_QaAdversarialTests.Money_boundaries..., US_0069_to_0076_QaAdversarialTests.Missing_wrong_typed_or_oversized_bodies...) | pass (us-0072 spec: "AC5 empty and invalid fields show a message next to the field, send nothing and keep what was typed; a server 400 maps to the fields"; also "phone width and dark mode: ..." and "opening the bid route directly (reload) goes back to Open jobs without an error page") |
| AC6 | n/a for the API (covered by US-0073 AC1 UTC overnight boundary) | pass (us-0072 spec: "AC6 23:00 today to 01:00 tomorrow is accepted (2 hours, UTC end on the next day) and My bids shows both dates") |

## Dev notes
