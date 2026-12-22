---
id: BUG-0070
title: POST /api/jobs/{id}/bids with a window shorter than one microsecond answers 500 instead of 400
story: US-0073
criterion: AC1
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. As an approved matching worker send `POST /api/jobs/{id}/bids` with `arrivalWindowStart` `2026-12-22T10:00:00.0000000Z` and `arrivalWindowEnd` `2026-12-22T10:00:00.0000001Z` (or `.0000009Z`), valid fees.

## Expected
`400 validation_failed` on `arrivalWindowEnd` ("end must be after the start"), or `201`. Never `500`.

## Actual
`500 server_error`. The handler compares full ticks (100 ns), so the end counts as "after" the start. Postgres stores microseconds, both values round to the same instant and the check constraint `ck_bids_arrival_window` fails (`23514`, not handled).

## Failing test
`US_0069_to_0076_QaAdversarialTests.BUG_0070_A_window_shorter_than_the_database_precision_is_never_a_500`

## Suggested fix (not applied)
Round both instants to microseconds (or require a minimum window such as 1 minute) before validating; also map `23514` to `validation_failed`.

## Fix evidence
`CreateBidHandler` cuts both instants to microsecond precision before validating, so a window under 1 microsecond answers 400 validation_failed on `arrivalWindowEnd` and the DB constraint is never hit. Test: BUG_0070_A_window_shorter_than_the_database_precision_is_never_a_500 passes.
