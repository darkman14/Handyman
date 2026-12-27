---
id: US-0093
title: Home shows which finished job I still have to rate
epic: E07
feature: F07.3
status: ready
---

## Story
As a client or a worker with a finished job, I want the home screen to tell me whom I still have to rate, so that I'm not surprised when I try to post or bid.

## Acceptance criteria
- **AC1** Given I owe one rating, when the home loads, then a banner says "Rate your finished job before posting a new request." (client) or "Rate your finished job before sending a new bid." (worker), with the job title and a button "Rate Jelena" / "Rate Ivana" that opens that job's rating form.
- **AC2** Given I owe several ratings, then the banner says "You have 2 finished jobs to rate." and its button opens the one finished first; after I rate it, the banner shows what is left. It counts all of them, also jobs not on the loaded pages of My requests or My bids.
- **AC3** Given I have rated everything, also when the other side hasn't rated yet, or my missing rating was given automatically after 14 days, then there is no banner on returning home, and I can post or bid.
- **AC4** Given a Done job whose other side is blocked, then it isn't in the banner, and `POST /api/jobs` or `POST /api/jobs/{id}/bids` doesn't answer `rating_pending` because of it.
- **AC5** Given I owe a rating, then the rest of the home still works: My requests, Open jobs, My bids, refresh and Profile.

## Business rules
- Rating gate: any Done job without the caller's own rating (workflow.md section 2).
- A blocked client's job is hidden from workers (workflow.md section 2; E06 Q6), so that rating could never be given (epic Q7).

## UI notes
- Banner at the top of the home for clients and workers, announced to screen readers, not dismissible. A worker pending approval sees both banners, approval first.
- It updates after a finish, a rating and pull to refresh. If the information can't be loaded, the home's existing error state applies.

## Out of scope
- The forms (US-0094), push reminders (E08), "Rate" labels on list rows.

## Test notes
- Seeded users: Ivana +381600000203 and Jelena +381600000102 see the banner on a fresh seed; Ana +381600000201, Milan +381600000202 and Nikola +381600000103 don't.
- Edge cases: more than 20 newer requests than the Done one; the other person blocked and later unblocked (the gate returns); a finish by the other side shows after refresh; Cancelled and Closed jobs never count.

## Open questions
- none

## Decisions
- 2026-12-26 (Q3, Q7, Q11, decided by the human): an automatic rating lifts the gate; a Done job whose other side is blocked doesn't count; copy as written.

## Dependencies
- Depends on US-0088 and US-0095. Changes the gate built in US-0060 and US-0074 (AC4).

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
