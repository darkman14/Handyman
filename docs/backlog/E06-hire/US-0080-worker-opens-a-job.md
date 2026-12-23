---
id: US-0080
title: Worker opens a job before and after bidding
epic: E06
feature: F06.2
status: in-qa
---

## Story
As a busy electrician deciding whether a job is worth the drive, I want to open it and see the full description and photos, and later come back to it from My bids, so that I bid only on jobs I can fix and can check what I offered.

## Acceptance criteria
- **AC1** Given I am Marko (approved) and Milan's Open electrical job matches my trades and neighborhoods, when I tap it in Open jobs, then the job page (`GET /api/jobs/{id}`, `200`) shows "#n <title>", trade, "neighborhood, municipality", street, description, posted time and the photos (tap to enlarge), and a "Send bid" button that opens the existing bid form.
- **AC2** Given I have a bid on a job in any status (active, accepted, rejected, withdrawn) and the job in any status, when I tap the row in My bids ("Open job"), then the same page shows the job and "Your bid" (window with both dates when the ends fall on different days, fees, note, status label as in My bids), and no "Send bid". A pending or re-pending worker can open jobs they bid on.
- **AC3** Given any worker job page that is not the hired worker's (US-0081), when the raw JSON is inspected, then it has neighborhood and street only: no house number, entrance, floor, apartment, address note, client id, name or phone keys at all.
- **AC4** Given a job I have no bid on, when it is not Open, not in my trades or neighborhoods, unknown, or its client is blocked, then the answer is `404 job_not_found` and the app shows "We couldn't find this job." with "Back"; given I am pending and have no bid on it, then `403 worker_not_approved` and the app shows the approval banner.
- **AC5** Given the caller is the job's client, the answer is the existing client view (unchanged); given an admin, `403 not_allowed`; no token, blocked or no profile: `401`, `403 user_blocked`, `404 profile_missing`. A web reload of the job page or of the bid route loads the page again (replaces E05 Q3 "go back to Open jobs").

## Business rules
- `GET /jobs/{id}`: client, matched worker or bidder; address filtered by role (workflow.md section 4).
- Bidders and matched workers get neighborhood and street only; hidden fields never serialized (workflow.md section 2, Address visibility).
- Only approved workers see open jobs in their trades and neighborhoods (workflow.md section 2); bidders and pending workers per E06 Q6 (decided 2026-12-23).
- Blocked users' open jobs are hidden (workflow.md section 2).

## UI notes
- New worker route for the job page (frontend-dev picks the path; the bid form stays reachable from it). Open jobs rows become tappable to the job page; My bids rows get "Open job" (accessible label "Open job #n <title>").
- Sections: header (number, title, status badge for non-Open jobs: "You're hired" for the hired worker on an Assigned job (US-0081), otherwise "Worker hired", "Finished", "Closed", "Cancelled"), "Problem", "Address" (street, "neighborhood, municipality"), "Photos" (none: "No photos"), "Your bid" (only with a bid), "Send bid" (only Open, no bid, approved).
- States: loading, not found "We couldn't find this job." + "Back", error "Something went wrong. Try again." + "Try again", pull to refresh.
- Strings in `src/i18n/en.ts`.

## Out of scope
- Full address, client name and phone for the hired worker (US-0081).
- Editing a bid; messaging the client; notifications (E08).

## Test notes
- Seeded users: Marko +381600000101 (matched to Milan's job, no bid), Jelena +381600000102 and Nikola +381600000103 (bids on Ana's job), Stefan +381600000104 (pending; with a test-inserted bid for AC2, without for AC4), Milan +381600000202 and Ana +381600000201 (client view), Admin +381600000999, Petar +381600000204 (block for the blocked-client case).
- Edge cases: Nikola after withdrawing still opens Ana's job; a worker who stopped covering the neighborhood but has a bid still opens it; job with 5 photos and with none; photo URL expired after a long open page (reload); job id not a GUID; worker on another worker's accepted job without own bid = 404; jobs of a blocked client disappear also for bidders.

## Open questions
- none

## Decisions
- 2026-12-23 (Q6, decided by the human): a worker may open a job when they have a bid on it in any bid status (incl. rejected and withdrawn) and any job status, approval not needed; or when approved, matched by trade and neighborhood, without a bid, and the job is Open. A pending or re-pending worker without a bid gets `403 worker_not_approved`; everyone else, and any job of a blocked client, `404 job_not_found`. Photos (signed URLs) go to all of them. Supersedes E05 Q3: the job page and the bid route load from their URL.
- 2026-12-23 (Q4, decided by the human): My bids rows stay street only (E05 Q6), also for the hired bid, and get "Open job" to this page.
- 2026-12-23 (Q9, decided by the human): copy "Open job", "Your bid" accepted.

## Dependencies
- None. Uses Open jobs (US-0069), bid form (US-0072), My bids (US-0075).

## API contract
`GET /api/jobs/{id}` answers `ClientJobResponse` for a client and `WorkerJobResponse` for a worker (OpenAPI oneOf). `WorkerJobResponse`: id, number, title, description, trade, area, street, status, createdAt, photoCount, photos[] (signed URLs), myBid (`BidResponse` or null). Errors: 401, 403 user_blocked/not_allowed/worker_not_approved, 404 profile_missing/job_not_found.

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass: HireTests.Matched_worker_without_a_bid_opens_an_open_job_with_street_only_and_signed_photos | pass: us-0080 "AC1 a matched worker opens the job from Open jobs ..." (keyboard Enter) and "AC1 photos: tap to enlarge and close" |
| AC2 | pass: HireTests.Worker_with_a_bid_opens_the_job_in_any_bid_and_job_status_and_sees_my_bid, HireTests.Pending_worker_with_a_bid_opens_the_job... | pass: us-0080 "AC2 a bid in any status opens from My bids ..." (active two-day, withdrawn, rejected on Assigned, Job cancelled, pending Stefan) and "flow: a bid sent from the job page ..." |
| AC3 | pass: HireTests.Rejected_and_withdrawn_bidders_see_street_only..., QaAdversarialTests.A_rejected_bidder_never_sees_more_than_the_street_on_any_job_status | pass: us-0080 "AC3 the raw JSON of a worker page has neighborhood and street only ..." |
| AC4 | pass: HireTests.Worker_without_a_bid_gets_404_when_..., HireTests.Pending_worker_without_a_bid_gets_403_worker_not_approved..., HireTests.Jobs_of_a_blocked_client_disappear_also_for_bidders | pass: us-0080 "AC4 a job I may not see is We couldn't find this job. with Back ..." and "AC4 a pending worker without a bid sees the approval banner" |
| AC5 | pass: HireTests.Job_page_callers_client_gets_the_client_view_others_are_404_admin_403_and_the_usual_401_403_404 (web reload part is app) | pass: us-0080 "AC5 the client who owns the job is sent to the request page ... a web reload of the job page and the bid route loads them again". Related BUG-0100 (low, open): a worker on /requests/<id> sees a broken client page (red test "BUG-0100 ...") |

## Dev notes
