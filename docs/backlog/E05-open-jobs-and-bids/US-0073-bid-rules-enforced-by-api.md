---
id: US-0073
title: Bid rules are enforced by the API
epic: E05
feature: F05.2
status: done
---

## Story
As a client comparing offers, I want every bid to be complete and sensible and each worker to bid only once, so that I compare real offers and nobody floods my request.

## Acceptance criteria
- **AC1** Given an approved matching worker, when `POST /api/jobs/{id}/bids` has an invalid body (window start in the past, end not after start, start more than 30 days ahead, window longer than 12 hours, diagnostic fee below 0 or above 100,000, hourly rate below 1 or above 100,000, a non-integer amount, note over 500 characters after trimming), then the answer is `400 validation_failed` naming each wrong field and no bid is created (limits per decision Q4; a start up to 1 minute before now is still accepted). Start and end are UTC instants compared as full date and time: a window from 22:00 UTC to 00:00 UTC of the next day is valid (`201`), while 22:00 UTC to 00:00 UTC of the same day (end before start) is `400` naming the end.
- **AC2** Given I already have a bid on the job in any status, including withdrawn, when I send another bid, then the answer is `409` with code `already_bid` and the first bid is unchanged. In the app: "You already sent a bid for this job."
- **AC3** Given two identical bids from the same worker sent at the same moment, when both reach the API, then exactly one is `201` and the other `409 already_bid`; the job has one bid from that worker.
- **AC4** Given the job is Assigned, Done, Closed or Cancelled, when a matching worker bids, then the answer is `409 job_not_open` and no bid is created. In the app: "This job is no longer open." and the job leaves Open jobs on refresh.
- **AC5** Given the job id is unknown, or the job is not in my trades or covered neighborhoods, or its client is blocked, when I bid, then the answer is `404 job_not_found` (the job's existence is not revealed) and no bid is created.

## Business rules
- One bid per worker per job, unique (`job_id`, `worker_id`); withdrawn still blocks rebidding (workflow.md section 2; E01 decision 2026-11-10). Code `already_bid` (workflow.md section 4).
- Worker can bid only while the job is Open (workflow.md section 2, Job lifecycle); code `job_not_open`.
- A worker sees and bids only on matching jobs (workflow.md section 2); blocked users' open jobs are hidden.
- Arrival window = two UTC instants (start, end), end after start; a window may cross midnight (E01 decision; decision 2026-12-22). The app enters and shows them in device local time. Money whole RSD.
- Order: caller checks (US-0071) → rating gate (US-0074) → body `400` → job lookup `404` → status `409 job_not_open` → duplicate `409 already_bid` (decision Q5).

## UI notes
- Messages on the bid form, as alerts near "Send bid", form values kept: "You already sent a bid for this job.", "This job is no longer open." The app checks the window on the full local date and time of each end before sending (same limits), and the server answer is mapped to the "From" or "To" row. Field messages for AC1: "The end must be after the start", "The start can't be in the past", "Pick a start within the next 30 days", "The window can be at most 12 hours", "Enter an amount from 0 to 100,000", "Enter an amount from 1 to 100,000", "The note can be at most 500 characters".
- `404 job_not_found`: "We couldn't find this job." with a button back to Open jobs.

## Out of scope
- Rating gate (US-0074), caller checks (US-0071), withdrawing (US-0076).

## Test notes
- Seeded users: Nikola Đorđević +381600000103 (already has an active bid on Ana's job: AC2 directly), Marko +381600000101 (AC3 parallel, AC5 on Ana's Appliance repair job = not matched), Jelena +381600000102 cannot be used for success paths (gated, US-0074). Tests create Assigned/Cancelled jobs and withdrawn bids themselves.
- Edge cases: overnight window 23:00 to 01:00 next day local time (ok, accepted case) and 23:00 to 01:00 same date (400 end not after start); overnight window of exactly 12 h (20:00 to 08:00 next day, ok) and 12 h + 1 min (400); window crossing a DST change counted in real hours; daytime window exactly 12 hours (ok) and 12 h + 1 min (400); start equal to now and 59 s in the past (ok), 2 minutes in the past (400); start exactly 30 days ahead (ok) and 30 days + 1 minute (400); fee "1500.5" or "1e3" (400); note 500 vs 501 chars, with invisible characters (reuse E04 rules from BUG-0058/0059); job id not a GUID (404 from routing, not 500); a job cancelled between list and submit (409); a worker who changed coverage after listing (404 after re-approval if no longer matching).

## Open questions
- none

## Decisions
- 2026-12-21 (Q4, decided by the human): window start not before now (1 minute leeway for clock skew), start within 30 days, end after start, window at most 12 hours; diagnostic fee 0-100,000 RSD (0 = free diagnostic); hourly rate 1-100,000 RSD; whole numbers only; note optional, trimmed, max 500 characters (empty after trimming = no note).
- 2026-12-21 (Q5, decided by the human): order caller checks → `409 rating_pending` → `400 validation_failed` → `404 job_not_found` (unknown job, job not in the worker's trades or neighborhoods, or blocked client's job) → `409 job_not_open` → `409 already_bid` (also after a withdrawn bid).
- 2026-12-22 (decided by the human): start and end each have their own date and time ("23:00 today to 01:00 tomorrow" is valid; "23:00 to 01:00 on the same day" is an end before the start, refused). App in device local time, API and database in UTC instants (app converts on send and on display). The Q4 limits stay: start not in the past (1 minute leeway), within 30 days, end after start, at most 12 hours.

## Dependencies
- Depends on US-0072 (`POST /api/jobs/{id}/bids` and the form).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (BUG-0070 fixed: a window under 1 microsecond gives 400). Exact boundaries: US_0069_to_0076_QaAdversarialTests.Window_start_and_length_boundaries_are_exact, US_0069_to_0076_QaAdversarialTests.Money_boundaries..., US_0069_to_0076_QaAdversarialTests.Note_length_counts_characters..., US_0069_to_0076_QaAdversarialTests.Control_and_invisible_characters... | pass in the app (us-0073 spec: "AC1 the form checks the limits before sending and the API refuses what slips through ..." and "AC1 server limits through the API: boundaries, UTC overnight window 201, same-day reverse 400 naming the end"); a non-integer or wrongly typed amount is 400 naming the field, BUG-0072 fixed (test "AC1 a non-integer or wrongly typed amount is 400 validation_failed naming the field (BUG-0072)") |
| AC2 | pass (US_0069_to_0076_OpenJobsAndBidsTests.A_second_bid_is_409_already_bid_also_after_withdrawing...; live) | pass (us-0073 spec: "AC2 a second bid is 409 already_bid, shown as \"You already sent a bid for this job.\", values kept, first bid unchanged") |
| AC3 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Two_simultaneous_identical_bids..., US_0069_to_0076_QaAdversarialTests.Eight_simultaneous_bids_from_one_worker...; live 6 parallel: one 201, five 409) | pass (us-0073 spec: "AC3 parallel identical bids: exactly one 201 and the others 409 already_bid; a double click on Send bid sends one request") |
| AC4 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Bid_on_a_job_that_is_not_open_is_409_job_not_open, Closed test) | pass (us-0073 spec: "AC4 a job that is no longer open: 409 job_not_open, \"This job is no longer open.\" and the job leaves Open jobs") |
| AC5 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Unknown_unmatched_or_blocked_clients_jobs_are_404..., US_0069_to_0076_QaAdversarialTests.A_worker_who_dropped_the_neighborhood_after_listing...) | pass (us-0073 spec: "AC5 unknown, unmatched or blocked-client job is 404 job_not_found and nothing is created; the form shows \"We couldn't find this job.\"") |

## Dev notes
