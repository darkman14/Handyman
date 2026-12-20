---
id: US-0062
title: Client opens one of their requests
epic: E04
feature: F04.2
status: done
---

## Story
As a client, I want to open a request I posted and see exactly what I sent and every offer workers made, so that I can check the details and weigh the offers before I hire someone.

## Acceptance criteria
- **AC1** Given I am Ana, when I tap "#n Dishwasher does not drain" in My requests, then the request page shows the number, title, status "Open", trade Appliance repair, posted date, the full description and the full address. That is "Njegoševa 24", "Entrance 2, floor 3, apartment 12", "Čubura, Vračar" and the note "Ring the bell marked Marković; the gate code is 1234."
- **AC2** Given my request has bids, when I open it (Ana: Nikola and Jelena), then section "Bids (2)" lists them newest first. Each shows the worker's name, rating average and count ("No ratings yet" when none), arrival window, diagnostic fee and hourly rate in RSD, the note, the time sent and the status ("Hired" for accepted, "Not selected" for rejected, no label for active). `GET /api/jobs/mine` returns the same fields per bid (bid id, worker id and name, rating sum or average and count, arrival window start and end in UTC, diagnostic fee, hourly rate, note, status, created time). It never returns the worker's phone. Withdrawn bids and bids of a blocked worker are not returned. When Nikola's bid on Ana's job is withdrawn, Ana sees only Jelena's bid and "Bids (1)".
- **AC3** Given a request I posted without entrance, floor, apartment or note, or with no bids, when I open it, then only the fields I filled are shown, with no empty labels or "null", and the bids section says "No bids yet".
- **AC4** Given I open a request page by its URL (web reload or a shared link), when it is my request, then it loads the same as from the list. When the id belongs to another client's job or to no job, then I see "We couldn't find this request." with "Back to My requests", and nothing of the other client's job is shown.
- **AC5** Given the data is slow or the call fails, when the page loads, then I see a loading state, and on failure "Something went wrong. Try again." with "Try again".

## Business rules
- The client always sees every address field of their own job (workflow.md section 2, Address visibility).
- The client compares bids with each worker's rating (workflow.md section 2, step 5). Bid fields come from `bids` (workflow.md section 3): arrival window (UTC), diagnostic fee and hourly rate (whole RSD), note, status, created time. The rating average comes from `users.rating_sum` / `rating_count`.
- No worker phone in any bid. Only the hired worker gets the other side's phone, and only the client's phone (workflow.md section 2, Address visibility); nothing gives the client a worker's phone before hire.
- Blocked users' active bids are hidden (workflow.md section 2, blocked rule).
- Withdrawn bids are never returned to the client; the client gets active, accepted and rejected bids (decision Q9).
- A client sees only their own jobs; another client's job looks the same as a missing one (`job_not_found` style, workflow.md section 4) and its content is never shown.
- Job number "#n" (E01 decision 2026-11-10); status labels as in US-0057 AC1.

## UI notes
- Route like `/requests/[id]`, opened from a My requests row (rows become tappable in this story). Header "Request #n", "Back" to My requests.
- Sections:
  - Title and status badge.
  - "Appliance repair · posted 8 Dec 2026".
  - "Problem": the full description.
  - "Address": street and house number; the "Entrance … floor … apartment …" line with only the parts that exist; neighborhood and municipality; the note.
  - "Bids (n)": one card per bid. The worker name, then "★ 4.6 (12)" or "No ratings yet", then "Arrives Tue 9 Dec, 09:00–12:00" in local time, "Diagnostic fee 1,500 RSD", "Hourly rate 2,500 RSD", the note, "Sent 3 hours ago" and the status label.
  - Photos are added to this page in US-0063.
- No "Hire" button yet (E06); bids are read-only.
- States: loading, error ("Something went wrong. Try again." + "Try again"), not found ("We couldn't find this request." + "Back to My requests").
- Strings in `src/i18n/en.ts` (`requests` group); `src/ui` components and `theme.ts` tokens only; data through TanStack Query hooks in `src/features/requests`. Whether the page reads the job from the My requests data or from a per-job call is decided by backend-dev and frontend-dev in the contract step.

## Out of scope
- Hire button and hiring (E06), cancel, finish and rate (E07), editing the request.
- Workers sending or withdrawing bids (E05).
- The hired worker's phone for the client (not a rule today; decide in E06 if wanted).
- Photos (US-0063). Worker view of a job (E05/E06).

## Test notes
- Seeded users: Ana Marković +381600000201 (all address fields filled; 2 active bids: Nikola, 14:00–18:00 tomorrow, 2,000 / 2,200 RSD, sent 3 h before seeding; Jelena, 09:00–12:00 tomorrow, 1,500 / 2,500 RSD, sent 4 h before seeding, so Nikola is listed first). Milan Kostić +381600000202 (no bids; opens Ana's request URL: not found). Ivana Nikolić +381600000203 (Done request, Jelena's bid "Hired"). Petar Stojanović +381600000204 after posting a request with only the required fields (AC3).
- Bid test data: the seed has only active bids (Ana) and one accepted bid (Ivana); seeded workers have no ratings. Rejected and withdrawn bids, rating values and a blocked worker's bid are not seeded, because there is no `POST /bids` until E05. API tests insert those rows themselves, and app tests mock them. For a blocked worker, the test sets and clears `blocked_at` on Nikola: Ana then sees only Jelena's bid. For a withdrawn bid (AC2), the API test sets Nikola's bid on Ana's job to withdrawn on a test database, or inserts a withdrawn bid on a job it creates; the app test mocks it (the bid is absent from the response). Never change the seeded rows on the shared database permanently.
- Edge cases: an id that isn't a valid id format, a random id, Milan's job id while signed in as Ana; arrival windows across midnight and shown in local time from UTC; fees of 0 and large amounts formatted; a bid with no note; a very long description, note and bid note wrap; the response body searched for every seeded worker phone (`+38160000010x`) must find none; reload on the page in the web build; Back from a deep link with no history goes to My requests.

## Open questions
- none

## Decisions
- 2026-12-12 (Q6): the request page shows the full bids from `GET /api/jobs/mine`, newest first; hiring stays in E06.
- 2026-12-16 (Q9): withdrawn bids are not returned; the client gets active, accepted and rejected bids.

## Dependencies
- Depends on US-0057 (My requests list and `GET /api/jobs/mine`). US-0058 makes requests without optional fields possible (AC3). Uses the seeded bids (US-0006).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (Get_job_returns_the_full_address...) | pass: "AC1 a row opens the request page with number, title, status, trade, date, description and the full address" |
| AC2 | pass (bids newest first, no phone: live JSON scan and Get_job_returns_the_full_address_and_the_bids...) | pass: "AC2 bids newest first...; no phone anywhere; withdrawn bids are absent", "AC2 accepted bid is labelled Hired..." |
| AC3 | pass (Get_job_without_optional_fields_and_bids_has_nulls...) | pass: "AC3 a request without entrance, floor, apartment, note or bids shows only what exists" |
| AC4 | pass (live 404 job_not_found for another client's and unknown id; non-guid 404) | pass: "AC4 deep link and reload...", "another client's request id, an unknown id and a malformed id show not found..." |
| AC5 | pass (BUG-0057 fixed, verified live 2026-12-19: GET job 200 with the surviving photos after one object was deleted)| pass: "AC5 a slow call shows the loading state; a failing call shows the error and Try again recovers"; 390 px, long text and dark mode pass |

## Dev notes
