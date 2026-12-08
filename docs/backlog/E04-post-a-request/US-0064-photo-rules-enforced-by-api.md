---
id: US-0064
title: Photo rules are enforced by the API
epic: E04
feature: F04.3
status: draft
---

## Story
As a client, I want my photos to be visible only to me (and later to the workers I deal with), and limited to a few real pictures per request, so that photos of my home never leak and requests stay quick to read.

## Acceptance criteria
- **AC1** Given my Open request already has 5 photos, when `POST /api/jobs/{id}/photos/upload-url` is called, then the answer is `409` with code `photo_limit_reached` and no URL is issued. However many URLs are requested in parallel or re-used, a job never ends up with more than 5 photos.
- **AC2** Given the job belongs to another client, or doesn't exist, when I call `POST /api/jobs/{id}/photos/upload-url`, then the answer is `404 job_not_found`. A worker or admin gets `403 not_allowed`, a caller without a profile `404 profile_missing`, a blocked user `403 user_blocked`, no token `401`. No URL is issued in any of these cases.
- **AC3** Given my job is Assigned, Done, Closed or Cancelled, when I ask for an upload URL, then the answer is `409 job_not_open` and no URL is issued.
- **AC4** Given a file that is not an allowed image type or is over the size limit, when I try to add it (asking for the URL or uploading through it), then it is refused and never appears as a photo of the job. The app shows "This file can't be added. Use a JPEG, PNG, WebP or HEIC photo up to 10 MB."
- **AC5** Given a photo of my job, when anyone opens its Storage path without a signed URL, then Storage refuses it (the bucket is private). Signed download URLs reach only the job's client in E04, and they stop working after their lifetime. Another client's `GET /api/jobs/mine` never contains them.

## Business rules
- Max 5 photos per job; private bucket `job-photos`; signed upload and download URLs come from the API (workflow.md section 1, Photos).
- `POST /jobs/{id}/photos/upload-url` is for the job's client (workflow.md section 4). Photos are added only while the job is Open (proposed, Q4; `job_not_open` is an existing code, workflow.md section 4).
- Error codes (proposed, Q4): limit `409 photo_limit_reached`; someone else's or a missing job `404 job_not_found` (don't reveal that it exists); wrong role `403 not_allowed`.
- File types and size (proposed, Q5): JPEG, PNG, WebP, HEIC; at most 10 MB.
- Profile, block and token checks as in US-0059.

## UI notes
- App reactions only (screens from US-0063): `photo_limit_reached` → "You can add up to 5 photos." and the photo list is refreshed; wrong type or size → the AC4 message; `job_not_open` → "Photos can only be added while the request is open."; other errors → "Something went wrong. Try again."
- Strings in `src/i18n/en.ts` (`requests` group).

## Out of scope
- Workers' access to photos (E05/E06 decide what bidders and the hired worker see).
- Deleting photos, cleaning up uploads that were never finished (a later chore if storage grows).
- Virus scanning, image moderation.

## Test notes
- Seeded users: Ana Marković +381600000201 (own Open job), Milan Kostić +381600000202 (Ana's job id → `404`), Nikola Đorđević +381600000103 (worker → `403 not_allowed`), +381600000301 (no profile → `404 profile_missing`), Ivana Nikolić +381600000203 (Done job → `409 job_not_open`), Petar Stojanović +381600000204 for blocked (test sets and clears `blocked_at`).
- Backend tests use a fake Storage behind the existing Storage interface (no real Supabase). The bucket privacy check (AC5) is manual or e2e against local Supabase.
- Edge cases: 6 parallel URL requests on a job with 0 photos (at most 5 photos end up attached); upload a 10 MB file and a 10 MB + 1 byte file; a `.jpg` name with PDF content; an SVG (refused); a download URL after its lifetime (refused by Storage); a job id in a wrong format (`404` or `400`, never `500`).

## Open questions
- Q4: Error codes and states for photos. Recommendation: limit = `409 photo_limit_reached` (a new code, added to the list in workflow.md section 4); another client's or a missing job = `404 job_not_found`; photos only while the job is Open, else `409 job_not_open`.
- Q5: File types and size. Recommendation as in US-0063: JPEG, PNG, WebP, HEIC, at most 10 MB each.

## Dependencies
- Depends on US-0063 (upload flow and bucket). Uses caller checks from US-0059.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | | |
| AC2 | | |
| AC3 | | |
| AC4 | | |
| AC5 | | |

## Dev notes
