---
id: US-0075
title: Worker sees My bids
epic: E05
feature: F05.3
status: in-progress
---

## Story
As a worker juggling several offers, I want to see every bid I sent and where each one stands, so that I know which jobs to keep time free for.

## Acceptance criteria
- **AC1** Given I am Jelena (active bid on Ana's job, accepted bid on Ivana's Done job), when I open my home, then My bids lists both, newest first, each with "#n <title>", trade, "neighborhood, municipality", street, my window in device local time (with the date of both ends when they fall on different local days) and fees, and a status label from `GET /api/bids/mine` (`200`): Ana's "Waiting for the client", Ivana's "Hired".
- **AC2** Given bids in every state, when the list loads, then labels are: active on an Open job "Waiting for the client", accepted "Hired", rejected "Not selected", withdrawn "Withdrawn", active on a Cancelled job "Job cancelled" (cancel leaves bid statuses unchanged). Labels are text, never colour alone. Bids on jobs of a blocked client are not returned (decision Q6).
- **AC3** Given any item, including an accepted bid on an Assigned or Done job, when the raw JSON of `GET /api/bids/mine` is inspected, then it has no house number, entrance, floor, apartment, address note, client phone or client name, and only the caller's own bids.
- **AC4** Given a worker with 25 bids, when they page with the cursor and "Load more", then they get 20 then 5, newest first by bid created time then id, no duplicates or gaps; an invalid cursor is `400 validation_failed` naming `cursor`.
- **AC5** Given a worker with no bids (Marko on a fresh seed), when the home loads, then My bids shows "You haven't sent any bids yet." and the API answers `200` with empty `items`, `nextCursor` null. Loading, error ("Something went wrong. Try again." + "Try again") and refresh work as in Open jobs.

## Business rules
- `GET /bids/mine`: own bids with job status (workflow.md section 4); cursor paging (workflow.md section 4).
- Workers see neighborhood and street only in E05 (workflow.md section 2, Address visibility); the hired worker's full address and client phone come in E06.
- Cancel leaves bid statuses unchanged (E01 decision 2026-11-10).
- Blocked users' open jobs are hidden (workflow.md section 2).
- Pending workers may see My bids (decision Q1, US-0071); clients and admins `403 not_allowed`.

## UI notes
- Worker home section "My bids" under Open jobs (pending worker: under the banner). Row: "#12 Dishwasher does not drain", "Appliance repair · Čubura, Vračar", street, window converted from UTC to device local time: one date when both ends are on the same local day ("Tomorrow 10:00-12:00"), both dates when they differ ("Today 23:00 - Tomorrow 01:00", further out "Fri 26 Dec 23:00 - Sat 27 Dec 01:00"), "Diagnostic 1,500 RSD · 2,500 RSD/h", status badge. Rows are not tappable in E05 (except the withdraw action, US-0076).
- Same "Load more" and refresh pattern as US-0057/US-0070.
- Strings in `src/i18n/en.ts` (`bids` group).

## Out of scope
- Job detail, full address and call button for the hired worker (E06); withdrawing (US-0076); filters.

## Test notes
- Seeded users: Jelena +381600000102 (2 bids), Nikola +381600000103 (1 active bid on Ana's job), Marko +381600000101 (none; empty state), Stefan +381600000104 (pending, empty, allowed). Rejected and withdrawn bids and cancelled jobs are inserted by the tests; 25 bids need 25 test jobs.
- Edge cases: bid on a job whose client is blocked disappears and comes back when unblocked; accepted bid on an Assigned job still shows street only; window shown in device time zone; overnight window (23:00 to 01:00 next day) shows both dates; a window on one local day that crosses midnight UTC shows one date; a device in another time zone may show the same bid with one or two dates; bids with the same created time across the page boundary; `GET /jobs/open` cursor on `/bids/mine` = 400.

## Open questions
- none

## Decisions
- 2026-12-21 (Q6, decided by the human): My bids returns all the worker's own bids including withdrawn, newest first (bid created time, then id). Item: bid id, window (UTC), diagnostic fee, hourly rate, note, bid status, created time; job id, number, title, trade, neighborhood with municipality, street, job status. Bids on blocked clients' jobs are hidden. Accepted bids show the street only in E05 (full address for the hired worker in E06).
- 2026-12-21 (Q7, decided by the human): the `201` answer of `POST /jobs/{id}/bids` uses this same item shape.
- 2026-12-21 (Q1, decided by the human): pending and re-pending workers may call `GET /bids/mine`.
- 2026-12-22 (decided by the human): the window (UTC instants in the API) is shown in device local time; when start and end fall on different local days, both dates are shown (overnight windows like "23:00 today to 01:00 tomorrow" are allowed, US-0072/US-0073).

## Dependencies
- Depends on US-0072 (bids created through the API) for the app flow; the list works on seeded bids alone.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (US_0069_to_0076_OpenJobsAndBidsTests.My_bids_lists_only_own_bids_newest_first...; seeded Jelena bids absent in dev DB) | pass (us-0075 spec: "AC1 Jelena sees both bids newest first with title, trade, neighborhood, street, window, fees and status"; "AC1 the window of an overnight bid shows both dates, a same-day window one date") |
| AC2 | pass (US_0069_to_0076_OpenJobsAndBidsTests.My_bids_lists_only_own_bids..., US_0069_to_0076_OpenJobsAndBidsTests.A_bid_on_a_blocked_clients_job_is_hidden_and_comes_back_when_unblocked; status and jobStatus fields give the labels) | pass (us-0075 spec: "AC2 labels: Waiting for the client, Hired, Not selected, Withdrawn, Job cancelled; a blocked client hides the bid until unblocked") |
| AC3 | pass (US_0069_to_0076_OpenJobsAndBidsTests.My_bids_lists_only_own_bids..., US_0069_to_0076_QaAdversarialTests.No_worker_response_leaks..., US_0069_to_0076_QaAdversarialTests.Another_workers_bid_is_not_in_my_bids...) | pass (us-0075 spec: "AC3 the raw JSON has no house number, entrance, floor, apartment, address note or client phone or name, and only my bids") |
| AC4 | pass for paging (US_0069_to_0076_OpenJobsAndBidsTests.My_bids_page_20_then_5...); cursor 400 ok, but cross-list cursor accepted: BUG-0069 | pass (us-0075 spec: "AC4 25 bids: 20 then Load more gives 5, no duplicates; an invalid or foreign cursor is 400 naming cursor"; BUG-0069 fixed) |
| AC5 | pass (US_0069_to_0076_OpenJobsAndBidsTests.My_bids_with_no_bids_is_200_with_empty_items; live Marko, Nikola 200 empty) | pass (us-0075 spec: "AC5 empty state, loading and error with Try again") |

## Dev notes
