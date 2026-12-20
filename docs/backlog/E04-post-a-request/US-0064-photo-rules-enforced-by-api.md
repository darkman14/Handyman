---
id: US-0064
title: Photo rules are enforced by the API
epic: E04
feature: F04.3
status: done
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
- `POST /jobs/{id}/photos/upload-url` is for the job's client (workflow.md section 4). Photos are added only while the job is Open (decision Q4; `job_not_open` is an existing code, workflow.md section 4).
- Error codes (decision Q4): limit `409 photo_limit_reached`; someone else's or a missing job `404 job_not_found` (don't reveal that it exists); wrong role `403 not_allowed`.
- File types and size (decision Q5): JPEG, PNG, WebP, HEIC; at most 10 MB.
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
- none

## Decisions
- 2026-12-12 (Q4): limit = `409 photo_limit_reached` (new code; proposed for the workflow.md section 4 error list, see epic README); another client's or a missing job = `404 job_not_found`; photos only while the job is Open, else `409 job_not_open`.
- 2026-12-12 (Q5): JPEG, PNG, WebP, HEIC, at most 10 MB each.

## Dependencies
- Depends on US-0063 (upload flow and bucket). Uses caller checks from US-0059.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (live 5 photos, 6th 409 photo_limit_reached; 7 parallel confirms gave 5x201 and 2x409; Twelve_parallel_confirms...) | pass: "AC1 a 6th photo is refused by the real API with 409 photo_limit_reached", "AC1 app reaction: photo_limit_reached..." |
| AC2 | pass (live and Photo_endpoints_for_a_missing_job...; path attacks Malformed_or_foreign_paths_are_400...) | pass: "AC2 not my job, a missing job and a worker..." |
| AC3 | pass (Upload_url_for_a_job_that_is_not_open..., A_job_that_stops_being_open_after_the_url_was_issued...; live not run, cannot move a job state through the API) | pass: "AC3 a job that is not Open answers 409 job_not_open; the app says so in words" |
| AC4 | pass (BUG-0061 fixed, verified live 2026-12-19: PDF, text, empty file and PNG-as-JPEG refused 400 path and the object deleted; JPEG, PNG, WebP confirm)| fail (BUG-0064, BUG-0065): "AC4 a text file, an SVG and a PDF are refused with the file message..." and "other errors on the request page say Something went wrong"; over-10-MB, fake .jpg and HEIC tests pass |
| AC5 | pass (live: bucket private, unsigned and anon-key reads refused, forged/swapped/alg-none tokens refused, other client never sees URLs; expiry not waited for) | pass for the private bucket (public and unsigned object URLs answer 4xx, in "AC2 real flow"); expiry of signed URLs not tested |

## Dev notes
