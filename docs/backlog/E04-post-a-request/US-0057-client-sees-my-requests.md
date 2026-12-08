---
id: US-0057
title: Client sees My requests
epic: E04
feature: F04.2
status: draft
---

## Story
As a client waiting for someone to fix my dishwasher, I want to see all the requests I posted and where each one stands, so that I know whether workers have answered without having to remember what I sent.

## Acceptance criteria
- **AC1** Given I am Ana (client, one Open dishwasher job with 2 bids), when I open the app, then my home shows a "Post request" button and My requests. My requests lists "#n Dishwasher does not drain", trade Appliance repair, neighborhood Čubura, status "Open", "2 bids" and the date posted, all from `GET /api/jobs/mine`.
- **AC2** Given a client with several requests in different statuses, when `GET /api/jobs/mine` is called, then it returns only the caller's own jobs (never another client's), newest first, each with number, title, trade, neighborhood, status, bid count, created time (UTC) and every address field (street, house number, entrance, floor, apartment, note).
- **AC3** Given I am Petar (client, no jobs), when I open the app, then My requests shows the empty state "You haven't posted any requests yet." with "Post request", and `GET /api/jobs/mine` answers `200` with an empty list.
- **AC4** Given `GET /api/jobs/mine` is slow or fails, when My requests loads, then I see a loading state, and on failure "Something went wrong. Try again." with "Try again". Pulling down (native) or "Refresh" (web) loads the list again.
- **AC5** Given I am Ivana (client, one Done job), when I open My requests, then it shows the job with status "Finished". Each status has its own label: Open "Open", Assigned "Worker hired", Done "Finished", Closed "Closed", Cancelled "Cancelled", and the status is not shown by colour alone.

## Business rules
- `GET /jobs/mine` returns the client's own jobs (workflow.md section 4).
- The client always sees all address fields of their own job (workflow.md section 2, Address visibility).
- Job lifecycle statuses (workflow.md section 2); job number shown "#n" (E01 decision 2026-11-10).
- Only clients with a profile: who else gets what answer is covered in US-0059.

## UI notes
- Client home = greeting ("Hi {name}", E03) + primary button "Post request" + section "My requests" + "Profile" + "Sign out". The "Post request" button opens the form from US-0058; until US-0058 is delivered it may be hidden.
- Worker and admin homes don't change in this story (no "Post request", no My requests).
- List row (a `src/ui` card): "#12 Dishwasher does not drain", second line "Appliance repair · Čubura", status badge, "2 bids" / "1 bid" / "No bids yet", posted date in the device locale ("8 Dec 2026"). Tapping a row opens the request page (US-0062); until then rows are not tappable.
- States: loading, empty ("You haven't posted any requests yet."), error ("Something went wrong. Try again." + "Try again"), success. Pull to refresh on native, a "Refresh" button on web.
- Strings in `src/i18n/en.ts` (`requests` group); `src/ui` components and `theme.ts` tokens only; data through a TanStack Query hook in `src/features/requests` (query is refreshed after posting, US-0058).

## Out of scope
- Bid details (worker, price, arrival window) and bid comparison (E06). Only the count is shown here (see Open questions).
- Cancel, finish, rate buttons (E07).
- Filtering, search, pagination.
- Photos on the list (US-0063 shows them on the request page).

## Test notes
- Seeded users: Ana Marković +381600000201 (Open job, 2 bids), Milan Kostić +381600000202 (Open job, "No bids yet"), Ivana Nikolić +381600000203 (Done job), Petar Stojanović +381600000204 (empty state). A worker (Nikola +381600000103) must never see a My requests section.
- Edge cases: Ana and Milan never see each other's jobs (call with each token); withdrawn bids: decide with the answer to Q6 whether they count (recommended: count only active and accepted bids); a long title wraps without breaking the row; Serbian letters in neighborhood names (Čubura, Đeram); a client with 30+ jobs (no pagination, list scrolls); dates shown in local time from UTC values; dark mode and large font.

## Open questions
- Q6: Does `GET /jobs/mine` return full bids in E04, or only a count? Recommendation: E04 returns only the bid count (active + accepted bids); full bids for comparison are added in E06 together with the hire screen, so the bid payload is designed once.
- Q8: Pagination of My requests? Recommendation: none in the MVP. Return all of the client's jobs, newest first (pilot clients have a handful each).

## Dependencies
- Uses the seeded sample jobs (US-0006) and the client home from E03 (US-0022).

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
