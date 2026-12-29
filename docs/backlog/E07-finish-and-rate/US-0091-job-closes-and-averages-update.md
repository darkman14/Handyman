---
id: US-0091
title: The job closes and both averages update, also when ratings arrive together
epic: E07
feature: F07.2
status: done
---

## Story
As a client or a worker, I want our job to close and our averages to be right however we time our ratings, so that neither of us stays stuck and the numbers can be trusted.

## Acceptance criteria
- **AC1** Given a Done job with one rating, when the second side rates, in either order, then the job is Closed with a close time in UTC, and both people's rating count goes up by 1 and their rating sum by the stars they received.
- **AC2** Given a Done job with only one rating, then neither person's average or count has changed.
- **AC3** Given a Done job without ratings, when the client and the hired worker rate at the same moment, then both answer `200`, two ratings are stored, the job is Closed and each average counted once. Repeated at least 20 times in the test, always the same (BUG-0010).
- **AC4** Given two Done jobs of the same worker, each missing one rating, when both close at the same moment, then the worker's count goes up by 2 and the sum by both ratings. Repeated at least 20 times.
- **AC5** Given a rating is refused (`400`, `404` or `409`) or its save fails, then the ratings, job status and averages are all unchanged.

## Business rules
- Closed when both have rated; both rating averages update (workflow.md section 2, Job lifecycle).
- Commands save all or nothing (US-0015).
- BUG-0010 must become an acceptance criterion of E07 (coordinator, 2026-11-24): AC3. How it is solved is a backend decision.

## UI notes
- No new screens. The result shows in US-0090 and US-0092.

## Out of scope
- Showing averages (US-0092), automatic ratings (US-0095), recalculating averages after an admin removes a rating.
- Repairing old stuck jobs: no endpoint could create ratings before E07.

## Test notes
- Real parallel requests against Testcontainers Postgres; assert ratings, job and user rows. The per-job lock doesn't cover AC4, where the jobs differ and the worker is the same.
- Flip the passing test `KNOWN_GAP_BUG_0010_parallel_ratings_by_both_parties_leave_the_job_Done_not_Closed` and set BUG-0010 to `fixed`.
- Seeded users: Ivana +381600000203 and Jelena +381600000102; Ana +381600000201 for the second job in AC4.
- Edge cases: two jobs between the same client and worker closing in parallel (no deadlock); one side double taps while the other rates.

## Open questions
- none

## Decisions
- 2026-12-26 (Q3, decided by the human): one rating never counts on its own; after 14 days the missing one is given automatically (US-0095) and goes through the same close and average update as here.

## Dependencies
- Depends on US-0088 and US-0089. Fixes BUG-0010.

## API contract
Same endpoint and fields as US-0088 (`POST /api/jobs/{id}/rating`, `myRating`, `otherRating`, `clientFirstName`); see its "API contract" section. No extra endpoint.

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): US_0091 AC1_* (both orders, closed_at UTC, sums add up) | |
| AC2 | pass (api): US_0091 AC2_One_rating_on_its_own_changes_no_average; QA bid-card test (3.33 stays, then 3.75) | |
| AC3 | pass (api): US_0091 AC3_* (20 rounds); QA US0091_AC3_Both_at_once_with_comments (20 rounds); full suite green twice | |
| AC4 | pass (api): US_0091 AC4_* and Edge_* (20 rounds); QA US0091_AC4_Three_jobs_of_the_same_worker (20 rounds) | |
| AC5 | pass (api): US_0091 AC5_* (refused ratings, forced failure rolls back); QA US0089_AC2_A_refused_body_leaves_the_door_open | |

## Dev notes
