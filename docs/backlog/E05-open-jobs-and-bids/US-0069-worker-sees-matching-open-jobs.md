---
id: US-0069
title: Approved worker sees open jobs that match their trades and neighborhoods
epic: E05
feature: F05.1
status: in-progress
---

## Story
As an approved electrician, I want to see the open jobs in my trades and the neighborhoods I cover, with the neighborhood and street, so that I can quickly decide which jobs are worth the drive.

## Acceptance criteria
- **AC1** Given I am Marko (approved; Electrical, Heating & AC; covers Novi Beograd and Zvezdara) on a fresh seed, when I open the app, then my home shows "Open jobs" with Milan's job: "#n <title>", "Electrical · Bežanijska kosa, Novi Beograd", the street and the date posted, from `GET /api/jobs/open` (`200`). Ana's Appliance repair job in Čubura is not listed.
- **AC2** Given open jobs that differ in one thing each (trade not mine, neighborhood not covered, status Assigned/Done/Closed/Cancelled, client blocked), when `GET /api/jobs/open` is called by a matching worker, then only jobs with my trade AND a covered neighborhood AND status Open AND a client who is not blocked are returned.
- **AC3** Given I already have a bid on an open matching job, in any status including withdrawn (Nikola on Ana's job), when I list open jobs, then that job is not in the list.
- **AC4** Given any open-job item, when the raw JSON of `GET /api/jobs/open` is inspected, then it has no house number, entrance, floor, apartment, address note, client phone, client name, client id or photo URL; it has exactly id, number, title, description, trade, neighborhood with municipality, street, created time and photo count (Q2). The seeded and test jobs fill every address field, so the check is real.
- **AC5** Given an approved worker with no matching open jobs (Nikola on a fresh seed), when the home loads, then Open jobs shows "No open jobs in your trades and neighborhoods right now." and the API answers `200` with empty `items` and `nextCursor` null.

## Business rules
- A worker sees only open jobs in their trades and covered neighborhoods, only after admin approval (workflow.md section 2). Approval and caller checks: US-0071.
- `GET /jobs/open` returns matching open jobs not yet bid on (workflow.md section 4); a withdrawn bid still blocks rebidding, so it also hides the job (E01 decision 2026-11-10).
- Matched workers get neighborhood and street only (workflow.md section 2, Address visibility; slice 5 tests).
- Blocked users' open jobs are hidden (workflow.md section 2).
- Coverage is at neighborhood level (slice 3); a job's area is always a neighborhood (E04).

## UI notes
- Worker home (approved): greeting, then section "Open jobs" (this story), then "My bids" (US-0075), "Profile", "Sign out". The placeholder text on the worker home goes away.
- Row (a `src/ui` card): "#14 Light switch sparks", second line "Electrical · Bežanijska kosa, Novi Beograd", third line the street ("Jurija Gagarina"), posted date in device locale. Rows open the bid form (US-0072); until then they are not tappable.
- States: loading, empty ("No open jobs in your trades and neighborhoods right now."), error ("Something went wrong. Try again." + "Try again"), success. Paging and refresh: US-0070.
- Client and admin homes don't change.
- Strings in `src/i18n/en.ts` (`openJobs` group); TanStack Query hook in `src/features/openJobs`.

## Out of scope
- Paging, refresh (US-0070); approval and wrong-role behavior (US-0071).
- Photos and job detail for workers (E06, decisions Q2/Q3).
- Notifying matched workers (E08); distance or sorting options.

## Test notes
- Seeded users: Marko Jovanović +381600000101 (sees Milan's job only), Nikola Đorđević +381600000103 (Appliance repair + Plumbing, Vračar + Novi Beograd; Ana's job hidden because he bid; Milan's job wrong trade: empty list), Jelena Petrović +381600000102 (already bid on Ana's job: empty). Clients for test jobs: Ana +381600000201, Milan +381600000202. If the dev DB has no seeded jobs, tests create their own (as in E04 QA).
- Edge cases: a job in Vračar municipality's neighborhood the worker covers vs a neighboring one they don't; a worker with two trades sees jobs of both; Plumbing job in Novi Beograd is shown to Nikola; a job whose client gets blocked disappears and reappears when unblocked; a job cancelled while listed disappears on refresh; withdrawn bid (test inserts) hides the job; a worker's coverage change sends them to pending (US-0071), not to a different list.

## Open questions
- none

## Decisions
- 2026-12-21 (Q2, decided by the human): an open-job item has id, number, title, description, trade, neighborhood with municipality, street, created time and photo count. No client name, id or phone, no photo URLs in E05 (photos for workers come with the E06 job detail).
- 2026-12-21 (Q1, decided by the human): a pending worker gets `403 worker_not_approved` on this endpoint (tested in US-0071).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (live + US_0069_to_0076_OpenJobsAndBidsTests.Open_jobs_lists_only_matching_open_jobs_of_unblocked_clients; seeded Milan job absent in dev DB, own job used) | pass (us-0069 spec: "AC1 home shows Open jobs with number, title, trade, neighborhood, street and date posted; unmatched jobs are not listed"; own fixture, seeded Milan job absent) |
| AC2 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Open_jobs_lists_only_matching..., US_0069_to_0076_QaAdversarialTests.A_cancelled_job_disappears_a_blocked_client_hides...) | pass (us-0069 spec: "AC2 only my trade AND covered neighborhood AND Open AND unblocked client are listed"; block/unblock and cancel/refresh checked in the app) |
| AC3 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Open_jobs_hides_a_job_with_my_bid_in_any_status..., live withdrawn then listed: hidden) | pass (us-0069 spec: "AC3 a job I already bid on, in any status including withdrawn, is not listed") |
| AC4 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Open_job_item_has_exactly_the_allowed_fields..., US_0069_to_0076_QaAdversarialTests.No_worker_response_leaks_address_beyond_street...; live raw JSON checked) | pass (us-0069 spec: "AC4 raw JSON has exactly the allowed fields and no address, phone, client or photo data") |
| AC5 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Open_jobs_with_no_match_is_200_with_empty_items; live Nikola and Jelena 200 empty) | pass (us-0069 spec: "AC5 an approved worker with no matching jobs sees the empty message and the API answers 200 with empty items"; dark mode and 390 px: "dark mode, phone width: rows have readable contrast and no horizontal scroll") |

## Dev notes
