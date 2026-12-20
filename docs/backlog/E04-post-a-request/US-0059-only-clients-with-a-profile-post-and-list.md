---
id: US-0059
title: Only clients with a profile can post and list requests
epic: E04
feature: F04.1
status: done
---

## Story
As a client, I want only real, signed-up clients to be able to post requests, so that workers spend their drive time on genuine jobs and nobody can post or read requests in someone else's name.

## Acceptance criteria
- **AC1** Given a signed-in user with no profile yet (+381600000301), when they call `POST /api/jobs` with a valid body or `GET /api/jobs/mine`, then the API answers `404` with code `profile_missing` and no job is created. In the app, opening the new-request or My requests screen without a profile takes them to onboarding, as `GET /api/me` already does (US-0021).
- **AC2** Given I am a worker (Nikola) or the admin, when I call `POST /api/jobs` with a valid body or `GET /api/jobs/mine`, then the API answers `403` with code `not_allowed` and no job is created. In the app, my home has no "Post request" and no My requests. Opening the new-request URL directly (web) takes me back to my home, with no error page.
- **AC3** Given a blocked client (Petar with `blocked_at` set by the test), when they call `POST /api/jobs` or `GET /api/jobs/mine`, then the API answers `403 user_blocked` and no job is created. The app shows the blocked screen (US-0010).
- **AC4** Given no token, an expired token or a token with an invalid `sub`, when either endpoint is called, then the API answers `401` with code `unauthorized` and no job is created.

## Business rules
- `POST /jobs` and `GET /jobs/mine` are for clients (workflow.md section 4, "Who" column). Wrong role gets `403 not_allowed` (error code list, workflow.md section 4).
- `404 profile_missing` on every user-scoped endpoint for a caller without a profile, `POST /jobs` first (E03 decision Q7; workflow.md section 7, slice 3).
- Blocked users get `403 user_blocked` on every API call (workflow.md section 2); missing or invalid token `401` (workflow.md section 4).
- Order of checks: token (`401`) → blocked (`403 user_blocked`) → profile (`404 profile_missing`) → role (`403 not_allowed`) → rating gate (US-0060) → body.
- One role per user, fixed once the profile exists (E01 decision 2026-11-10, E03 Q2): a worker can't post by switching role.

## UI notes
- No new screens. The client home and the new-request screen appear only for role `client` (`GET /api/me`).
- Worker or admin opening the new-request or My requests route: redirect to their home (no "Something went wrong" dead end, see BUG-0054).
- A `profile_missing` answer from these endpoints is handled like the one from `GET /api/me`: go to onboarding.

## Out of scope
- Workers listing open jobs (E05); admin listing jobs (E10).
- Hiding a blocked client's open jobs from workers (E05).

## Test notes
- Seeded users: no-profile numbers +381600000301 to +381600000303 (don't create a profile on the one used for AC1, or use a fresh one); Nikola Đorđević +381600000103 (approved worker); Stefan Ilić +381600000104 (pending worker, also `403 not_allowed`); Admin +381600000999; Petar Stojanović +381600000204 for blocked (tests set and clear `blocked_at` themselves, never delete seeded rows).
- Edge cases: a worker body that is otherwise perfect still gets `403`, not `400`; a no-profile caller with an invalid body gets `404 profile_missing`, not `400`; a blocked worker gets `403 user_blocked`, not `not_allowed`; job count in the database unchanged after every refused call.

## Open questions
- none

## Dependencies
- Depends on US-0058 (`POST /api/jobs`) and US-0057 (`GET /api/jobs/mine`). Uses `profile_missing` (US-0021) and caller checks (US-0001, US-0002).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (live for 303/103/no token; Caller_without_a_profile..., Worker_and_admin..., Blocked_user..., Missing_or_invalid_token...) | pass: "AC1 no profile: both endpoints answer 404 profile_missing... and the app goes to onboarding" |
| AC2 | pass (live for 303/103/no token; Caller_without_a_profile..., Worker_and_admin..., Blocked_user..., Missing_or_invalid_token...) | pass: "AC2 worker (Nikola, approved)...", "AC2 pending worker (Stefan) and admin..." |
| AC3 | pass (live for 303/103/no token; Caller_without_a_profile..., Worker_and_admin..., Blocked_user..., Missing_or_invalid_token...) | pass: "AC3 blocked client..." (a fixture client, not Petar) |
| AC4 | pass (live for 303/103/no token; Caller_without_a_profile..., Worker_and_admin..., Blocked_user..., Missing_or_invalid_token...) | pass: "AC4 no token and a bad token answer 401 unauthorized" |

## Dev notes
