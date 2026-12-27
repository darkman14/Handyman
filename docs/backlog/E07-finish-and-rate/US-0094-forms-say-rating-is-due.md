---
id: US-0094
title: Request and bid forms say up front that a rating is due
epic: E07
feature: F07.3
status: ready
---

## Story
As a client or a worker who owes a rating, I want to know before I fill in a form, so that I don't type everything and then get refused.

## Acceptance criteria
- **AC1** Given Ivana owes a rating, when she opens "Post request" from the home or by its URL, then she sees "Rate your finished job before posting a new request." and "Rate Jelena" instead of the form.
- **AC2** Given Jelena owes a rating, when she opens the bid form from a job page or by its URL, then she sees "Rate your finished job before sending a new bid." and "Rate Ivana" instead of the form; she can still read the job page itself.
- **AC3** Given they tap the button and submit the rating, when they open the form again, then it shows normally and posting or bidding answers `201`, without signing in again or reloading the app.
- **AC4** Given the rating became due while the form was already open (the other side finished the job), when I submit and get `409 rating_pending`, then the message shows with the "Rate" button and what I typed is kept until I leave the form.

## Business rules
- The gate blocks posting and bidding only (workflow.md section 2, Rating gate). The API stays the authority; the app only shows it earlier.

## UI notes
- Reuse the copy and banner of US-0093, with "Back" as the secondary action. The form's loading state shows until the app knows whether a rating is due, so the form doesn't flash.

## Out of scope
- Saving a draft of the form while the user goes to rate.

## Test notes
- Seeded users: Ivana +381600000203 (client), Jelena +381600000102 (worker), Ana +381600000201 and Nikola +381600000103 (not gated).
- Edge cases: several ratings due (the form stays blocked until the last one); two tabs, rate in one and submit in the other; browser back after rating; E04 and E05 e2e specs that expect the message only on submit need updating.

## Open questions
- none

## Decisions
- 2026-12-26 (Q11, decided by the human): the rating message replaces the form while a rating is due; copy as written.

## Dependencies
- Depends on US-0093. Uses US-0058, US-0060, US-0072 and US-0074.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | | |
| AC2 | | |
| AC3 | | |
| AC4 | | |

## Dev notes
