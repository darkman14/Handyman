---
id: E04
title: Clients post repair requests
slice: 4
status: draft
---

## Goal
A client with a broken dishwasher can describe the problem in the app or in the browser and post it as a request: trade, title, description, up to 5 photos and a structured address (neighborhood, street, house number, and optionally entrance, floor, apartment and a note). The neighborhood is pre-filled from the client's home neighborhood. The client then finds every request they posted in My requests, with its status and the offers workers sent, and can open each one to check what they sent and read the bids. The API owns every rule:
- Only clients with a profile can post.
- The address is complete and stored as a neighborhood, which is what matching in E05 needs.
- A client with a finished job they haven't rated is stopped with `rating_pending`.
- A store code from a flyer is attached to the client's first request.

Existing pieces this epic builds on:
- the `Job` and `JobPhoto` entities and the `jobs` / `job_photos` tables (E01);
- `users.home_area_id`, set for every seeded client (dev seed, workflow.md section 7 "Covers / lives in");
- the seeded sample jobs and bids (US-0006);
- `GET /api/trades` and `GET /api/areas` (US-0019, US-0020);
- the trade and area pickers (US-0023, US-0024);
- the profile and `profile_missing` (E03);
- a server-side Supabase Storage client (signed download URLs only, no signed upload URLs yet).

## Success measure
- A seeded or new client posts a request with 2 photos on web, iOS and Android in under 3 minutes and sees it at the top of My requests as "#n", status Open.
- API tests prove that:
  - a request can't be saved without a neighborhood (a real neighborhood, not a municipality or city), a street and a house number;
  - only clients with a profile can post;
  - `rating_pending` stops a client with an unrated Done job;
  - photo URLs only go to the job's client;
  - bids shown to the client never contain a worker's phone.
- In the pilot: every posted job has a neighborhood-level area and a house number (0 incomplete addresses), and we track the share of requests with at least one photo.

## Features
- F04.1 Post a request
- F04.2 My requests
- F04.3 Request photos

## Rules for this epic
- **Client only.** `POST /api/jobs` and `GET /api/jobs/mine` are for clients. A caller with no profile gets `404 profile_missing` (E03 decision Q7), a worker or admin gets `403 not_allowed`, a blocked user `403 user_blocked` (US-0059).
- **Structured address.** Neighborhood, street and house number are required; entrance, floor, apartment and address note are optional. The area must be a neighborhood (workflow.md section 1, Location; section 2 step 2). Field limits are in US-0058 (Q1).
- **Home neighborhood (Q2, PO interpretation, confirmed 2026-12-16).** The user answered "use neighborhood". It works as follows:
  - The new-request form pre-fills the neighborhood from `users.home_area_id` when it is set.
  - The first successful `POST /jobs` sets `users.home_area_id` to the request's neighborhood when it is still empty. Later posts never overwrite it.
  - The client can choose a different neighborhood for each request.
  - Onboarding and the profile screens don't change.
  - All seeded clients already have a home neighborhood; only clients created through onboarding start without one (US-0058).
- **The client always sees the full address** of their own request (workflow.md section 2, Address visibility). E04 serves only the client's own jobs; filtered views for workers come in E05/E06.
- **Bids for the client (Q6).** `GET /api/jobs/mine` returns each job's bids, newest first:
  - bid id;
  - worker id and name;
  - the worker's rating average and count;
  - arrival window;
  - diagnostic fee and hourly rate;
  - note, status and created time.

  It never returns a worker's phone, and it leaves out withdrawn bids (Q9) and a blocked worker's bids. The bid count is active + accepted + rejected. The list shows the count (US-0057); the request page shows the bids (US-0062). Hiring stays in E06.
- **Paging (Q8).** `GET /api/jobs/mine` is paged:
  - opaque `cursor`, 20 per page;
  - newest first, stable order by created time descending then id;
  - response `{ items, nextCursor }`;
  - an invalid cursor gets `400 validation_failed` naming `cursor`;
  - "Load more" in the app (US-0057).
- **Rating gate (Q7).** `POST /api/jobs` answers `409 rating_pending` while the caller has a Done job without their rating, checked before the body (workflow.md section 2; US-0060).
- **Store code (Q3).** The API links a received store code to the client's first job only. Unknown codes are ignored (slice 9 test). There is no field in the app; E09 sends the code (US-0061).
- **Photos (Q4, Q5).**
  - Max 5 per job, in the private bucket `job-photos`.
  - Signed upload and download URLs come from the API. The app never talks to Storage with its own rights (workflow.md section 1, Photos).
  - Photos can be added only while the job is Open.
  - Errors: `409 photo_limit_reached`, `404 job_not_found`, `409 job_not_open`.
  - Files: JPEG, PNG, WebP, HEIC, at most 10 MB.
- Job number shown as "#n" (E01 decision 2026-11-10).

## Out of scope
- Notifying matched workers (E08) and workers seeing open jobs (E05). **Carry to E05:** open-job and bid responses never contain house number, entrance, floor, apartment or note; an unapproved worker can't list jobs. E05 also brings `POST /jobs/{id}/bids`; until then bids exist only from the seed or from test inserts.
- **Carry to E05 and E08 (paging, Q10):** `GET /jobs/open` and `GET /bids/mine` (E05) and `GET /notifications` (E08) reuse the cursor convention from US-0057:
  - opaque `cursor`, 20 per page, a stable order;
  - response `{ items, nextCursor }`;
  - an invalid cursor gets `400 validation_failed` naming `cursor`;
  - "Load more" in the app.
- **Carry to E05 (Q9):** withdrawing a bid hides it from the client and from the client's bid count, but still blocks the worker from bidding again.
- The hire action and hire button, job detail for workers, `GET /jobs/{id}` (E06). **Carry to E06:** decide whether the client gets the hired worker's phone (no rule today; E04 never returns it).
- Cancel, finish, rating form and the gate banner (E07). E04 only shows the `rating_pending` message when the client submits.
- Capturing the store code from `/r/{code}`, deep links and `?ref=` (E09). E04 only makes the API attach a code it receives.
- Editing a posted request, deleting photos after posting, filtering or search in My requests.
- Showing or editing the home neighborhood on the profile.
- Admin view of jobs (E10).

## Open questions (epic level)
- none

## Decisions
- 2026-12-12 (Q1): field limits accepted as recommended (US-0058).
- 2026-12-12 (Q2): the client's home neighborhood is used: pre-fill, and set on the first successful post. This is a PO interpretation, see Rules for this epic.
- 2026-12-12 (Q3): store code is an API rule only in E04 (US-0061).
- 2026-12-12 (Q4): `409 photo_limit_reached`, `404 job_not_found`, `409 job_not_open` (US-0064).
- 2026-12-12 (Q5): JPEG, PNG, WebP, HEIC, max 10 MB; the app shrinks to 2000 px (US-0063).
- 2026-12-12 (Q6): `GET /jobs/mine` returns full bid details, newest first, no worker phone (US-0057, US-0062).
- 2026-12-12 (Q7): gate checked before the body; the app reacts on submit only (US-0060).
- 2026-12-12 (Q8): My requests is paged with a cursor, 20 per page (US-0057).
- 2026-12-16 (Q2 confirmed): the user confirmed the home-neighborhood interpretation above.
- 2026-12-16 (Q9): withdrawn bids are not returned to the client and not counted; the client gets active, accepted and rejected bids; bid count = active + accepted + rejected. A withdrawn bid still blocks the worker from bidding again (US-0057, US-0062).
- 2026-12-16 (Q10): cursor paging is the general rule for every list that can grow. The human adds the paging paragraph to workflow.md section 4.

## Proposed workflow.md changes (for the human; the PO doesn't edit workflow.md)
The general cursor-paging paragraph in section 4 (Q10) is being added by the human and is not repeated here.
- Section 4, line 124: `| GET /jobs/mine | Client | Own jobs with bids |` → `| GET /jobs/mine | Client | Own jobs with their bids (no worker phone), newest first, paged: ?cursor=, 20 per page, { items, nextCursor } |`.
- Section 4, line 126: `| POST /jobs/{id}/photos/upload-url | Client | Signed Supabase Storage upload URL |` → `| POST /jobs/{id}/photos/upload-url | Client | Signed Supabase Storage upload URL; job must be Open, max 5 photos, JPEG/PNG/WebP/HEIC up to 10 MB |`.
- Section 4, line 143 error code list: add `photo_limit_reached` after `already_bid`.
- Section 2, line 87 (Address visibility): append "Bids shown to the client carry the worker's name and rating, never the worker's phone."
- Section 7, line 622 (slice 4 row): Backend `GET /jobs/mine` → "`GET /jobs/mine` (paged, with bids)" and add "first post sets the client's home neighborhood"; Frontend "New request form with neighborhood picker" → "New request form with neighborhood picker (pre-filled from the home neighborhood)".
