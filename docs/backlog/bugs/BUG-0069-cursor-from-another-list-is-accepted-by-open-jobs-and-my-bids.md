---
id: BUG-0069
title: A cursor from another list (My requests, My bids, Open jobs) is accepted instead of 400 validation_failed
story: US-0070
criterion: AC3
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. As a client with 21 requests call `GET /api/jobs/mine` and keep `nextCursor`.
2. As a matching worker call `GET /api/jobs/open?cursor=<that cursor>` (same with a `GET /api/bids/mine` cursor on `/api/jobs/open`, and an Open jobs cursor on `/api/bids/mine`).

## Expected
`400 validation_failed` naming `cursor` ("a cursor the API didn't issue ... another list's cursor such as one from GET /api/jobs/mine").

## Actual
`200`. All three lists share one cursor format (created time + id, `ListMyJobsHandler.EncodeCursor/DecodeCursor`), so a foreign cursor is silently used as a position. No data of another list or user leaks (every list still filters by caller and matching), but the story criterion is not met and a stale cursor from another list returns a wrong page instead of an error.

## Failing tests
- `US_0069_to_0076_QaAdversarialTests.BUG_0069_A_cursor_from_the_clients_my_requests_list_is_rejected_by_open_jobs_and_my_bids`
- `US_0069_to_0076_QaAdversarialTests.BUG_0069_A_cursor_from_my_bids_is_rejected_by_open_jobs_and_the_other_way_round`

## Suggested fix (not applied)
Put a list tag (for example `"o"`, `"m"`, `"b"`) into the cursor payload and check it in `DecodeCursor`, or sign the cursor per list.

## Fix evidence
Each list tags its cursor (j My requests, o Open jobs, b My bids) inside the opaque payload and `ListMyJobsHandler.DecodeCursor(cursor, list)` rejects any other tag with 400 validation_failed naming `cursor`. The E04 My requests cursor uses tag j; valid cursors still page. Tests: both BUG_0069 tests in US_0069_to_0076_QaAdversarialTests pass.
