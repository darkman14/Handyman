---
id: US-0070
title: Open jobs load 20 at a time
epic: E05
feature: F05.1
status: in-progress
---

## Story
As a worker in a busy area, I want Open jobs to load quickly a page at a time and stay in a stable order, so that I can scroll through new jobs without missing or repeating any.

## Acceptance criteria
- **AC1** Given 25 matching open jobs, when `GET /api/jobs/open` is called without a cursor, then it answers `200` with 20 items, newest first (created time descending, then id), and a `nextCursor`; calling it with that cursor returns the other 5 and `nextCursor` null, with no duplicates or gaps.
- **AC2** Given I scrolled to the end of Open jobs, when I tap "Load more", then the next page appears below the loaded rows; on the last page "Load more" is gone. A job posted between pages is not duplicated on page 2 and appears after refresh.
- **AC3** Given a cursor the API didn't issue (random text, cut off, another list's cursor such as one from `GET /api/jobs/mine`), when `GET /api/jobs/open?cursor=…` is called, then the answer is `400 validation_failed` naming `cursor`. Unknown query parameters are ignored.
- **AC4** Given a job on page 1 that I then bid on, gets hired or is cancelled, when I load page 2, then the paging still has no gaps or duplicates among the jobs that remain open.
- **AC5** Given the list call is slow or fails, when Open jobs loads, then I see a loading state, and on failure "Something went wrong. Try again." with "Try again"; when "Load more" fails, loaded rows stay and "Try again" appears at the end. Pull down (native) or "Refresh" (web) reloads from the first page.

## Business rules
- Cursor paging convention (workflow.md section 4; E04 decisions Q8, Q10): opaque cursor, 20 per page, created time desc then id, `{ items, nextCursor }`, invalid cursor `400 validation_failed` naming `cursor`.
- Matching and privacy as in US-0069 apply to every page.

## UI notes
- Same "Load more" button pattern as My requests (US-0057): loading state on the button, no infinite scroll, works with keyboard and screen reader.
- Pull to refresh on native, "Refresh" on web (refreshes the whole worker home).

## Out of scope
- Page-size parameter, filters, search.

## Test notes
- Seeded users: Marko Jovanović +381600000101. Test creates 21+ / 25 jobs (Electrical in Bežanijska kosa) for a test client (Milan +381600000202 or a fresh no-profile number +381600000301..303 turned into a client). App tests mock the pages.
- Edge cases: exactly 20 (one page, no "Load more"); 21; jobs with the same created time across the page boundary; Ana's `GET /jobs/mine` cursor used on `/jobs/open` (400, never another list's data); empty `cursor=` (first page or 400, never 500); a 10 KB cursor; dark mode, large font.

## Open questions
- none

## Dependencies
- Depends on US-0069 (`GET /api/jobs/open` and the list).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Open_jobs_page_20_then_5..., US_0069_to_0076_QaAdversarialTests.Exactly_20_is_one_page_and_21..., US_0069_to_0076_QaAdversarialTests.Jobs_with_one_identical_created_time_page...) | pass (us-0070 spec: "AC1 the API gives 20 then 5, newest first, no duplicates or gaps") |
| AC2 | n/a for the API part; no duplicate on page 2 is covered by US_0069_to_0076_QaAdversarialTests.Paging_stays_consistent_when_a_page_1_job_gets_a_bid... | pass (us-0070 spec: "AC2 Load more appends the next page, disappears on the last page, and a job posted meanwhile is not duplicated and shows after refresh") |
| AC3 | FAIL: BUG-0069 (cross-list cursor gives 200). Random, cut-off, empty, 7 KB, repeated and forged cursors pass (US_0069_to_0076_QaAdversarialTests.Tampered_cursors_are_400..., US_0069_to_0076_QaAdversarialTests.A_long_or_repeated_cursor...) | pass (us-0070 spec: "AC3 cursors the API did not issue are 400 validation_failed naming cursor, also another list cursor"; BUG-0069 fixed) |
| AC4 | pass (US_0069_to_0076_QaAdversarialTests.Paging_stays_consistent_when_a_page_1_job_gets_a_bid...) | pass (us-0070 spec: "AC4 a job on page 1 that is cancelled or bid on does not break page 2") |
| AC5 | n/a for the API (app behavior) | pass (us-0070 spec: "AC5 loading state, error with Try again, Load more failure keeps rows, Refresh reloads the first page") |

## Dev notes
