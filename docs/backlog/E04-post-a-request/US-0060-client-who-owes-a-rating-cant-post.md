---
id: US-0060
title: Client who owes a rating can't post
epic: E04
feature: F04.1
status: done
---

## Story
As a worker who finished a job, I want the client to rate me before they can post their next request, so that ratings actually get written and good workers stand out.

## Acceptance criteria
- **AC1** Given I am Ivana (client with a Done job and no rating from me), when I fill in a valid request and tap "Post request", then `POST /api/jobs` answers `409` with code `rating_pending` and no job is created. The app shows "Rate your finished job before posting a new request." near the button and keeps everything I typed.
- **AC2** Given Ivana sends a body to `POST /api/jobs` that also has field errors (for example no house number), when it is sent, then the answer is still `409 rating_pending`, not `400`. The gate is checked before the body.
- **AC3** Given a client whose only Done job already has their own rating (the worker hasn't rated yet), when they post a valid request, then the job is created. The gate counts only the caller's own missing rating, not the other side's.
- **AC4** Given a client whose jobs are only Open, Assigned, Closed or Cancelled (Ana, Milan, or a client whose job is Closed), when they post a valid request, then the job is created. Only Done jobs without the caller's rating block posting.

## Business rules
- Rating gate: `POST /jobs` returns `409` with code `rating_pending` if the caller has any `Done` job without their rating (workflow.md section 2, Business rules; section 7, slice 4 tests).
- Done: both sides must rate. Until they do, the client can't post (workflow.md section 2, Job lifecycle).
- Gate before field validation, so the client hears about it at once (decision Q7).
- A post refused by the gate doesn't set the client's home neighborhood (US-0058 AC3).

## UI notes
- On the new-request form: the `rating_pending` message "Rate your finished job before posting a new request." as an alert near "Post request" (announced, not colour only). The form keeps its values; no automatic retry.
- No banner on the home and no rating form in E04: the gate banner, a check before opening the form and the rating form come in E07.
- String in `src/i18n/en.ts` (`requests` group).

## Out of scope
- Rating a job, the gate banner on the home, revealing ratings (E07).
- The same gate on `POST /jobs/{id}/bids` (E05).

## Test notes
- Seeded users: Ivana Nikolić +381600000203 (Done job with Jelena, no ratings): gated. Ana Marković +381600000201 and Milan Kostić +381600000202: not gated. For AC3 and the Closed case of AC4 the test inserts the ratings itself on a job it creates (never changes Ivana's seeded job permanently; the seed doesn't re-run on existing data).
- Edge cases: Ivana with an invalid body (AC2); a client with two Done jobs, one rated by them and one not (gated); a Cancelled job never gates; the gate is checked per caller (Jelena's missing rating on the same job doesn't matter for clients, and Jelena is a worker anyway: `403 not_allowed`, US-0059); job count unchanged after a `409`.

## Open questions
- none

## Decisions
- 2026-12-12 (Q7): the API checks the gate before the body (AC2); in E04 the app reacts only on submit; the up-front gate banner comes in E07.

## Dependencies
- Depends on US-0058 (`POST /api/jobs` and the form). Uses the seeded Done job (US-0006).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (Client_with_an_unrated_done_job..., Only_the_other_sides_rating..., Jobs_that_are_not_done_never_gate_posting; live not run: no seeded Done job in dev DB) | pass: "AC1 a client with a Done job and no rating of their own sees the message near the button..." (a fixture Done job; Ivana has no job on this DB so she is not gated here) |
| AC2 | pass (Client_with_an_unrated_done_job..., Only_the_other_sides_rating..., Jobs_that_are_not_done_never_gate_posting; live not run: no seeded Done job in dev DB) | pass: "AC2 the gate is checked before the body" |
| AC3 | pass (Client_with_an_unrated_done_job..., Only_the_other_sides_rating..., Jobs_that_are_not_done_never_gate_posting; live not run: no seeded Done job in dev DB) | pass: "AC3 a Done job with my own rating... does not block" |
| AC4 | pass (Client_with_an_unrated_done_job..., Only_the_other_sides_rating..., Jobs_that_are_not_done_never_gate_posting; live not run: no seeded Done job in dev DB) | pass: "AC4 only Done jobs without my rating block", "two Done jobs, one rated by me and one not: gated" |

## Dev notes
