---
id: US-0089
title: Rating rules are enforced by the API
epic: E07
feature: F07.2
status: done
---

## Story
As a worker whose next jobs depend on my rating, I want only the person I worked with to rate me, once and within the rules, so that my average is honest.

## Acceptance criteria
- **AC1** Given `POST /api/jobs/{id}/rating`, when the caller has no valid token, is blocked, has no profile, or is an admin, then `401`, `403 user_blocked`, `404 profile_missing` or `403 not_allowed`, before the body is checked.
- **AC2** Given stars missing, 0, 6, negative, 4.5 or text, then `400 validation_failed` naming `stars`; given a comment over 500 characters after trimming or of a wrong type, then `400` naming `comment`. A missing, null or blank comment is stored as no comment. No input gives a `500`.
- **AC3** Given an unknown job, another client's job, or a worker who is not the hired one (no bid, rejected or withdrawn), then `404 job_not_found` and no rating is stored.
- **AC4** Given the client or hired worker of an Open (client only), Assigned or Cancelled job, when they rate, then `409 job_not_done` and no rating is stored.
- **AC5** Given I already rated this job, when I rate again, while it is Done or after it Closed, then `409 already_rated` and my first rating is unchanged; two identical requests at the same moment store one rating and give one `200` and one `409 already_rated`.

## Business rules
- One rating per person per job (workflow.md section 3).
- The ratee is always the other party and is never taken from the body (workflow.md section 2).
- Rating needs neither worker approval nor a clear rating gate; it is how the gate is cleared.

## UI notes
- No new screens. Messages are in US-0088.

## Out of scope
- Both sides rating at the same moment (US-0091), moderation of comments.

## Test notes
- Seeded users: Ivana +381600000203, Jelena +381600000102, Nikola +381600000103, Milan +381600000202 (another client), Admin +381600000999, no-profile number +381600000301.
- Edge cases: comment of exactly 500 and 501 characters; a NUL character (see BUG-0046) and invisible characters; extra body fields such as another person's id are ignored; a hired worker pending approval again can rate; a caller who owes several ratings can give any of them first.
- The domain answers `job_not_done` for a Closed job today; AC5 asks for `already_rated` from outside.

## Open questions
- none

## Decisions
- 2026-12-26 (Q5, Q6, decided by the human): comment at most 500 characters; codes as written. After an automatic rating (US-0095) the person's own attempt is `409 already_rated` too.

## Dependencies
- Depends on US-0088 (the endpoint).

## API contract
Same endpoint and fields as US-0088 (`POST /api/jobs/{id}/rating`, `myRating`, `otherRating`, `clientFirstName`); see its "API contract" section. No extra endpoint.

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): US_0089 AC1_* (4 tests, bad body ignored) | |
| AC2 | pass (api): US_0089 AC2_* matrix; QA US0089_AC2_Odd_bodies_and_encodings_are_never_5xx, ..._huge_comment_and_wrong_content_type | |
| AC3 | pass (api): US_0089 AC3_* (unknown, other client, no bid, rejected, withdrawn); live 404 probes on 5080 | |
| AC4 | pass (api): US_0089 AC4_* (Open, Assigned, Cancelled; client and worker) | |
| AC5 | pass (api): US_0089 AC5_* (closed, 20-round identical-request race); QA US0089_AC2_A_refused_body_leaves_the_door_open | |

## Dev notes
