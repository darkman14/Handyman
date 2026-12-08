---
id: E04
title: Clients post repair requests
slice: 4
status: draft
---

## Goal
A client with a broken dishwasher can describe the problem in the app or in the browser and post it as a request: trade, title, description, up to 5 photos and a structured address (neighborhood, street, house number, and optionally entrance, floor, apartment and a note). The client then finds every request they posted in My requests, with its status, and can open each one to check what they sent. The API owns every rule. Only clients with a profile can post. The address is complete and stored as a neighborhood, which is what matching in E05 needs. A client with a finished job they haven't rated is stopped with `rating_pending`. A store code from a flyer is attached to the client's first request.

Existing pieces this epic builds on: the `Job` and `JobPhoto` entities and the `jobs` / `job_photos` tables (E01), the seeded sample jobs (US-0006), `GET /api/trades` and `GET /api/areas` (US-0019, US-0020), the trade and area pickers (US-0023, US-0024), the profile and `profile_missing` (E03), and a server-side Supabase Storage client (signed download URLs only, no signed upload URLs yet).

## Success measure
- A seeded or new client posts a request with 2 photos on web, iOS and Android in under 3 minutes and sees it at the top of My requests as "#n", status Open.
- API tests prove that a request can't be saved without a neighborhood (a real neighborhood, not a municipality or city), a street and a house number. They also prove that only clients with a profile can post, that `rating_pending` stops a client with an unrated Done job, and that photo URLs only go to the job's client.
- In the pilot: every posted job has a neighborhood-level area and a house number (0 incomplete addresses), and we track the share of requests with at least one photo.

## Features
- F04.1 Post a request
- F04.2 My requests
- F04.3 Request photos

## Rules for this epic
- **Client only.** `POST /api/jobs` and `GET /api/jobs/mine` are for clients. A caller with no profile gets `404 profile_missing` (E03 decision Q7), a worker or admin gets `403 not_allowed`, a blocked user `403 user_blocked` (US-0059).
- **Structured address.** Neighborhood, street and house number are required; entrance, floor, apartment and address note are optional. The area must be a neighborhood (workflow.md section 1, Location; section 2 step 2).
- **The client always sees the full address** of their own request (workflow.md section 2, Address visibility). E04 serves only the client's own jobs; filtered views for workers come in E05/E06.
- **Rating gate.** `POST /api/jobs` answers `409 rating_pending` while the caller has a Done job without their rating (workflow.md section 2).
- **Store code.** The store code goes on the client's first job only (workflow.md section 2, step 1-2). Unknown codes are ignored (slice 9 test).
- **Photos.** Max 5 per job, private bucket `job-photos`, signed upload and download URLs come from the API. The app never talks to Storage with its own rights (workflow.md section 1, Photos).
- Job number shown as "#n" (E01 decision 2026-11-10).

## Out of scope
- Notifying matched workers (E08) and workers seeing open jobs (E05). **Carry to E05:** open-job and bid responses never contain house number, entrance, floor, apartment or note; an unapproved worker can't list jobs.
- Bid comparison, hire, job detail for workers, `GET /jobs/{id}` (E06).
- Cancel, finish, rating form and the gate banner (E07). E04 only shows the `rating_pending` message when the client submits.
- Capturing the store code from `/r/{code}`, deep links and `?ref=` (E09). E04 only makes the API attach a code it receives.
- Editing a posted request, deleting photos after posting, pagination of My requests.
- Admin view of jobs (E10).

## Open questions (epic level)
1. Field limits (US-0058). Recommended: title 3 to 100, description 10 to 2000, street 2 to 100, house number 1 to 10, entrance/floor/apartment at most 10 each, note at most 500 (all trimmed, all within the column sizes).
2. Client home neighborhood, deferred from E03 Q4 (US-0058). Recommended: no home neighborhood question and no writes to `users.home_area_id` in the MVP. A later small story pre-fills the address from the client's latest request.
3. Store code in E04 (US-0061). Recommended: API rule only. `POST /jobs` takes an optional code and links it on the first job; unknown codes are ignored; no manual field; E09 makes the app send it.
4. Photo error codes (US-0064). Recommended: `409 photo_limit_reached` (new code), `404 job_not_found` for someone else's job, `409 job_not_open` when the job isn't Open.
5. Photo files (US-0063, US-0064). Recommended: JPEG, PNG, WebP, HEIC, at most 10 MB; the app shrinks to 2000 px before upload.
6. Bids in `GET /jobs/mine` (US-0057). Recommended: count only (active + accepted) in E04; full bids in E06.
7. Rating gate (US-0060). Recommended: the API checks the gate before the body; in E04 the app reacts on submit only; E07 adds the up-front banner.
8. Pagination of My requests (US-0057). Recommended: none in the MVP, newest first.

## Decisions
- none yet
