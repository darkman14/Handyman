---
id: BUG-0060
title: createdAt in the POST /api/jobs answer has 100 ns precision, later reads have microseconds
story: US-0058
criterion: AC1
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. `POST /api/jobs`, note `createdAt` (for example `2026-12-18T18:00:40.6118697+00:00`).
2. `GET /api/jobs/{id}` or `GET /api/jobs/mine`: `createdAt` is `2026-12-18T18:00:40.611869+00:00`.

## Expected
The same value everywhere (Postgres stores microseconds). A client that compares or de-duplicates by created time, or builds its own cursor from the POST answer, sees two values for one job.

## Actual
The POST answer returns the in-memory `DateTimeOffset.UtcNow` (7 digits); the database keeps 6 and every read returns that.

## Evidence
- Failing test: `US_0057_to_0064_QaAdversarialTests.BUG_0060_The_created_time_in_the_post_answer_is_the_one_read_back_later`
- Live local API, as above.

## Suggested fix (optional)
Truncate `CreatedAt` to microseconds when the job is created (`Job.Post` / handler), so the entity and the stored row agree.

## Fix evidence
2026-12-18: Job.Post truncates CreatedAt to microseconds, so the POST answer equals later reads. Tests BUG_0060_..., Post_truncates_the_created_time_to_microseconds (domain) pass.

Verified live 2026-12-19 (qa-api): fixed build on the local API with real Storage; Debug full suite 1223/1223 green.
