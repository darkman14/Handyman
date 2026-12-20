---
id: US-0057
title: Client sees My requests
epic: E04
feature: F04.2
status: done
---

## Story
As a client waiting for someone to fix my dishwasher, I want to see all the requests I posted, where each one stands and how many workers have answered, so that I don't have to remember what I sent or chase anyone.

## Acceptance criteria
- **AC1** Given I am Ana (client, one Open dishwasher job with 2 active bids), when I open the app, then my home shows a "Post request" button and My requests. The list has "#n Dishwasher does not drain", Appliance repair, Čubura, status "Open", "2 bids" and the date posted, all from `GET /api/jobs/mine`. Status labels: Open "Open", Assigned "Worker hired", Done "Finished" (Ivana's job), Closed "Closed", Cancelled "Cancelled", never by colour alone.
- **AC2** Given a client with requests, when `GET /api/jobs/mine` is called without a cursor, then it answers `200` with the first page: at most 20 of the caller's own jobs (never another client's), newest first (created time descending, then id), and a `nextCursor`. Each job has number, title, description, trade, neighborhood, status, created time (UTC), every address field and its bids (bid content: US-0062).
- **AC3** Given a client with 25 requests, when I scroll to the end of My requests and tap "Load more", then the remaining 5 appear below the first 20, in order, with no duplicates or gaps. That holds even if a new request was posted in between. On the last page `nextCursor` is null and "Load more" is gone.
- **AC4** Given I am a client with no requests (Petar on a fresh seed), when I open the app, then My requests shows "You haven't posted any requests yet." with "Post request", and `GET /api/jobs/mine` answers `200` with an empty `items` list and `nextCursor` null.
- **AC5** Given a cursor that is not one the API issued (random text, a cut-off value, a value from a different format), when `GET /api/jobs/mine?cursor=…` is called, then the answer is `400 validation_failed` naming `cursor`. Unknown query parameters are ignored.
- **AC6** Given the list call is slow or fails, when My requests loads, then I see a loading state, and on failure "Something went wrong. Try again." with "Try again". When "Load more" fails, the rows already loaded stay and "Try again" appears at the end. Pulling down (native) or "Refresh" (web) reloads from the first page.

## Business rules
- `GET /jobs/mine` returns the client's own jobs with their bids (workflow.md section 4; decision Q6).
- Paging (decision Q8; workflow.md section 4 has no paging convention yet). The cursor is opaque, page size is fixed at 20, and the order is newest first, stable by created time descending then id. The response is `{ items: [...], nextCursor: string | null }`. The only query parameter is `cursor`.
- The client always sees all address fields of their own job (workflow.md section 2, Address visibility).
- Bid count on the list = the bids the client can see: active + accepted + rejected. Withdrawn bids are never returned and never counted (decision Q9). Bids of a blocked worker are hidden and not counted (workflow.md section 2).
- Job lifecycle statuses (workflow.md section 2); job number shown "#n" (E01 decision 2026-11-10).
- Who may call the endpoint (profile, role, block, token) is US-0059.

## UI notes
- Client home = greeting ("Hi {name}", E03) + primary button "Post request" + section "My requests" + "Profile" + "Sign out". "Post request" opens the form from US-0058 (may be hidden until US-0058 is delivered).
- Worker and admin homes don't change (no "Post request", no My requests).
- List row (a `src/ui` card): "#12 Dishwasher does not drain", second line "Appliance repair · Čubura", status badge, "No bids yet" / "1 bid" / "2 bids", posted date in the device locale ("8 Dec 2026"). Rows open the request page (US-0062); until then they are not tappable.
- Paging: a "Load more" button at the end of the list while `nextCursor` is set (loading state on the button; no automatic infinite scroll, so it works the same with keyboard and screen reader on web). After posting a request (US-0058) the list reloads from the first page.
- States: loading, empty ("You haven't posted any requests yet."), error ("Something went wrong. Try again." + "Try again"), success. Pull to refresh on native, "Refresh" on web.
- Strings in `src/i18n/en.ts` (`requests` group); `src/ui` components and `theme.ts` tokens only; data through a TanStack Query (infinite query) hook in `src/features/requests`.

## Out of scope
- Showing bid details (US-0062) and hiring (E06).
- Cancel, finish, rate buttons (E07).
- Filtering, search, a page-size parameter.
- Photos on the list (US-0063 shows them on the request page).

## Test notes
- Seeded users: Ana Marković +381600000201 (Open job, 2 active bids from Jelena and Nikola), Milan Kostić +381600000202 (Open job, "No bids yet"), Ivana Nikolić +381600000203 (Done job, 1 accepted bid from Jelena: "1 bid", status "Finished"), Petar Stojanović +381600000204 (no jobs on a fresh seed; empty state). A worker (Nikola +381600000103) must never see a My requests section.
- Paging data: no seeded client has more than one job. API tests create 21+ and 41+ jobs for a test client themselves (or a no-profile number +381600000301 to 303 after creating a client profile). App tests mock the pages; the e2e paging check posts its own jobs or is mocked.
- Edge cases: exactly 20 jobs (one page, `nextCursor` null, no "Load more"); 21 jobs (second page has 1); two jobs with the same created time (order by id, nothing lost or repeated across the page boundary); a job posted between page 1 and page 2 (not duplicated on page 2; appears after refresh); a job with 1 active and 1 withdrawn bid shows "1 bid" (the API test inserts the withdrawn bid); a job with 1 accepted and 2 rejected bids shows "3 bids"; Ana's cursor used by Milan (returns only Milan's jobs or `400`, never Ana's); empty `cursor=` (treated as first page or `400`, never `500`); a 10 KB cursor; long titles wrap; dark mode and large font.

## Open questions
- none

## Decisions
- 2026-12-12 (Q6): `GET /api/jobs/mine` returns full bid details per job, newest bid first; the list shows the count, the request page shows the bids (US-0062).
- 2026-12-12 (Q8): My requests is paged. Cursor, 20 per page, newest first, stable order created time desc then id, `{ items, nextCursor }`, invalid cursor `400 validation_failed` naming `cursor`, "Load more" in the app.
- 2026-12-16 (Q9): withdrawn bids are not returned and not counted; the count is active + accepted + rejected. A withdrawn bid still blocks the worker from bidding again (E01 decision).
- 2026-12-16 (Q10): cursor paging is the general rule for every list that can grow (workflow.md section 4, paragraph added by the human); this endpoint is the first to use it.

## Dependencies
- Uses the seeded sample jobs and bids (US-0006) and the client home from E03 (US-0022).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (seeded jobs absent in dev DB; fields and bid count by US_0057_to_0064_PostARequestTests.List_returns_only_the_callers_jobs_with_every_field_and_the_full_address, Bid_count_and_bids_exclude_withdrawn...) | pass: us-0057 "AC1 the home shows Post request and My requests; a row has number, title, trade, neighborhood, status, bid count and date" and "workers and the admin see no Post request and no My requests" (fixtures on a new client; the seeded Ana job is absent on this DB) |
| AC2 | pass (live 23 jobs, 20 + 3; List_pages_25_jobs..., Jobs_with_the_same_created_time...) | pass: "AC2 the list shows only my own requests" |
| AC3 | pass (live and Cursor_of_the_page_boundary_never_repeats_or_skips_jobs_when_45_jobs_share_one_created_time) | pass (mocked pages): "AC3 mocked: 25 requests...", "exactly 20 requests", "Load more works with the keyboard" |
| AC4 | pass (List_for_a_client_without_requests_is_an_empty_page; live Petar empty) | pass: "AC4 a client with no requests sees the empty message and Post request" |
| AC5 | pass (live 8 bad cursors 400; Invalid_cursors_are_400..., Well_formed_base64_with_the_wrong_content_is_400_naming_cursor, Cursor_variants_of_a_real_cursor...) | pass: "AC5 an invalid cursor is a 400 validation_failed naming cursor" (4 values incl. 2000 chars; a 10 KB cursor is blocked by the browser/server request-line limit, not testable from a page) |
| AC6 | n/a for API (app only); API side: 200/400/404 problem answers checked | pass: "AC6 loading state...", "failed list shows the error with Try again", "when Load more fails...", "Refresh reloads from the first page" |

## Dev notes
