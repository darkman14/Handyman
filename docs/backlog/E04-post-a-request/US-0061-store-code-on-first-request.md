---
id: US-0061
title: Store code is attached to the client's first request
epic: E04
feature: F04.1
status: draft
---

## Story
As a partner store, I want the client's first request to remember which store's flyer brought them, so that we can see how many repairs our referrals produce.

## Acceptance criteria
- **AC1** Given Mila (client, no jobs yet) posts a valid request with store code "VRACAR01", when `POST /api/jobs` succeeds, then the new job is linked to the store Home Center Vračar. The code is matched ignoring case and surrounding spaces ("vracar01 " works too).
- **AC2** Given a client who already has a job in any status (Ana, or Petar after posting once, or a client whose only job is Cancelled), when they post a valid request with a valid store code, then the job is created and no store is linked to it.
- **AC3** Given a client with no jobs posts with an unknown store code ("NOPE99") or an empty one, when it is sent, then the job is created without a store and the answer is the same success as without a code (no error, nothing reveals whether a code exists).
- **AC4** Given a body that sets a store id directly instead of a code, when it is sent, then that value is ignored and no store is linked unless a valid code was sent on the first job.

## Business rules
- The store code is attached to the client's first job (workflow.md section 2, step 2). "First" means the client has no other job at all, whatever its status.
- An unknown code is ignored (workflow.md section 7, slice 9 tests: "unknown code ignored").
- Referral codes are unique and matched case-insensitively (E01 decision 2026-11-10).
- Seeded store: Home Center Vračar, code `VRACAR01` (workflow.md section 7, Seeded development data).

## UI notes
- None in E04: the app has no store code field. The app starts sending the code it kept from `/r/{code}` or `?ref=` in E09 (proposed, Q3). The new-request form (US-0058) is unchanged.

## Out of scope
- `GET /r/{code}`, deep links, `?ref=` on web, keeping the code in the app until the first job (E09).
- Showing the store to the client or the worker; store reports (E10 or later).
- A manual "Store code" field on the form (see Q3).

## Test notes
- Seeded users: Mila Pavlović +381600000205 (no jobs, "referred by VRACAR01" only as a manual E09 reminder, nothing is stored on her profile); Ana Marković +381600000201 (already has a job: never linked). Tests that use Mila's first-job state must run on a fresh database or a fresh no-profile number (+381600000301 to 303, after creating a client profile), because once Mila posts she is no longer a first-time client.
- Observable through API tests: the stored job's store link (the response and `GET /api/jobs/mine` don't need to show it in E04).
- Edge cases: "VRACAR01", "vracar01", " VRACAR01 " link; "VRACAR0", "VRACAR011", a code with a tab or non-breaking space inside (as BUG-0001) don't link; very long code (ignored or `400`, never `500`); two first posts in parallel by the same client: at most one of them gets the store.

## Open questions
- Q3: How far does store code go in E04? Recommendation: E04 builds only the API rule. `POST /api/jobs` accepts an optional store code and links it on the client's first job only; unknown codes are silently ignored. There is no manual field in the form, and E09 makes the app send the code it kept from the flyer link.

## Dependencies
- Depends on US-0058 (`POST /api/jobs`). Uses the seeded store (US-0018).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | | |
| AC2 | | |
| AC3 | | |
| AC4 | | |

## Dev notes
