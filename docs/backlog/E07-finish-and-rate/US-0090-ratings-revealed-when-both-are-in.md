---
id: US-0090
title: Ratings are revealed only when both are in
epic: E07
feature: F07.2
status: done
---

## Story
As a client or a worker, I want ratings to stay hidden until we have both rated, so that each of us can be honest without fearing a reply in kind.

## Acceptance criteria
- **AC1** Given Jelena rated the Done job and Ivana hasn't, when Ivana loads `GET /api/jobs/{id}`, `GET /api/jobs/mine` or `GET /api/me`, then nothing in the JSON contains Jelena's stars or comment, or says that she has rated; Jelena sees her own rating on her job page.
- **AC2** Given Ivana now rates too, then her `200` answer has status `closed` and both ratings, and her page shows "Closed", "Your rating" and "Jelena's rating" with stars and comment.
- **AC3** Given the job is Closed, when Jelena reloads it, then she sees both ratings too, headed "Your rating" and "Ivana's rating"; a rating without a comment shows only the stars.
- **AC4** Given the job is Closed, then Jelena's job JSON has no house number, entrance, floor, apartment, address note, client phone or full client name, only the first name needed for the heading; Ivana's JSON has no worker phone; neither page has a Call button.
- **AC5** Given Nikola bid on the job and wasn't hired, when he opens it while Done or Closed, then his JSON contains no rating and no client first name.

## Business rules
- The other side's rating is returned only when both ratings exist (workflow.md section 2, Business rules).
- Closed: ratings are revealed to both (workflow.md section 2, Job lifecycle).
- Closed goes back to street only and no phones; hidden fields are never serialized (workflow.md section 2, Address visibility).

## UI notes
- Section "Ratings" on both job pages, read-only `Stars` with an accessible label such as "Rating 4 of 5".
- When my rating closes the job, the page switches straight to the revealed state with the banner "Rating sent".

## Out of scope
- Showing comments to anyone else, replying to a rating, a "Jelena has rated" hint, automatic ratings and their label (US-0095).

## Test notes
- Seeded users: Ivana +381600000203, Jelena +381600000102, plus Nikola +381600000103 with a rejected bid on a job the test creates.
- Edge cases: both orders (client first, worker first); inspect raw JSON, not only the screen; the error for a second rating doesn't mention the other side; the worker's average on bid cards doesn't move after only one rating (US-0091).

## Open questions
- none

## Decisions
- 2026-12-26 (Q4, decided by the human): the other side's rating shows only when both exist; an automatic rating counts (US-0095). Comments only to the two people.
- 2026-12-26 (Q12, decided by the human): heading "Ivana's rating". The hired worker gets the client's first name on a Closed job, a narrow exception to E06 Q2; full name and phone stay hidden.

## Dependencies
- Depends on US-0088 and US-0091.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): QA US0090_AC1_Before_the_client_rates... / ..._worker_rates... (raw JSON of GET job, /jobs/mine, /me, errors) | pass (`us-0090-ratings-revealed-when-both-are-in.spec.ts`: "AC1 worker rated first") |
| AC2 | pass (api): US_0088 US0090_When_both_rated_the_job_is_closed_and_each_side_sees_both_ratings | pass (`us-0090-ratings-revealed-when-both-are-in.spec.ts`: "AC2 client second", "AC2 dark mode at 390 px", "AC2 the second rater ... already_rated") |
| AC3 | pass (api): US_0088 US0090_When_both_rated... (worker reload via GET) | pass (`us-0090-ratings-revealed-when-both-are-in.spec.ts`: "AC3 worker reloads the Closed job", "AC3 other order") |
| AC4 | pass (api): QA US0090_AC4_Closed_worker_json_has_no_private_address_phone_or_surname... (raw text) + US_0088 US0090_A_closed_job_hides... | pass (`us-0090-ratings-revealed-when-both-are-in.spec.ts`: "AC4 Closed worker page", "AC4 Closed client page") |
| AC5 | pass (api): QA US0090_AC5_The_rejected_bidder_sees_no_ratings... (Done and Closed, raw text) | pass (`us-0090-ratings-revealed-when-both-are-in.spec.ts`: "AC5 rejected bidder"; plus US-0091 bid-card average test) |

## Dev notes
