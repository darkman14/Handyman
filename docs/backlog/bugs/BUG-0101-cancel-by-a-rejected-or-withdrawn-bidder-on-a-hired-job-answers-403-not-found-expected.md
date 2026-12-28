---
id: BUG-0101
title: Cancel by a rejected or withdrawn bidder on a job that is no longer Open answers 403 not_allowed instead of 404 job_not_found
story: US-0086
criterion: AC3
severity: medium
status: closed
found-by: qa-api
---

## Steps to reproduce
1. Ana posts a job, Jelena and Nikola bid, Ana hires Jelena (job Assigned, Nikola's bid Rejected).
2. Nikola calls `POST /api/jobs/{id}/cancel`.
3. Repeat with a worker whose bid was withdrawn, and with the job in Done.

## Expected
US-0086 AC3: "a job that is no longer Open where the worker isn't the hired one (no bid, rejected or withdrawn bid)" answers `404 job_not_found`, the job unchanged. Same as the worker with no bid (which does get 404) and as `POST /finish` for the same callers (which does get 404).

## Actual
`403 not_allowed`. This tells a rejected or withdrawn bidder that the job exists and is in a state they may not see. In `CancelJob.ByWorker`, the visibility check runs only when the worker has no bid (`if (bid is null)`); any worker with a bid of any status skips it and then fails the `hired` check with `ForbiddenException.NotAllowed()`. The 403 is right only for a worker who can open an Open job (AC2).

The existing test `US_0083_ClientCancelsOpenRequestTests.A_rejected_bidder_cannot_cancel_an_assigned_job` asserts `403 not_allowed` and so contradicts AC3; it should be changed to 404 with the fix.

## Evidence
- Failing tests (US_0086_CancelRulesTests): `AC3_Cancel_by_a_rejected_bidder_is_404_job_not_found_on_an_assigned_job`, `AC3_Cancel_by_a_rejected_bidder_is_404_on_a_cancelled_or_done_job_too`, `AC3_Cancel_by_a_worker_whose_bid_was_withdrawn_is_404_job_not_found_on_an_assigned_job`.
- Impact is a small information leak (job id existence and state for a worker who lost the bid), nothing changes on the job.

## Suggested fix (optional)
In `CancelJob.ByWorker`, when the worker has a bid but `job.Status != Open` and the bid is not the accepted one, throw `NotFoundException("job")`. Keep 403 only for a worker (with a bid or matching) who can open an Open job. Update the US-0083 test above.

## Resolution
Fixed in commit 9e0b3f6; verified by the three AC3 tests in US_0086_CancelRulesTests.cs and the full backend suite (1530 of 1530).
