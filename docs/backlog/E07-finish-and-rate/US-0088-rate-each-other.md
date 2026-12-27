---
id: US-0088
title: Client and worker rate each other after the work
epic: E07
feature: F07.2
status: ready
---

## Story
As a client or a hired worker, I want to rate the other person once the work is finished, so that good people get more work and I can use the app again.

## Acceptance criteria
- **AC1** Given a Done job I haven't rated, when I open it as the client (Ivana) or the hired worker (Jelena), then the page shows "Rate Jelena" / "Rate Ivana" with five stars, none picked, "Comment (optional)" and "Submit rating"; right after I mark work as finished, the same section appears without leaving the page.
- **AC2** Given I pick 4 stars and type a comment, when I tap "Submit rating", then `POST /api/jobs/{id}/rating` with `{ stars, comment }` is sent once (also on a double tap) and answers `200` with the updated job in my own shape.
- **AC3** Given it succeeded and the other side hasn't rated, then the form is replaced by my own rating and "You'll see Jelena's rating once they have rated you too.", the status stays "Finished", and the form is still gone after a reload.
- **AC4** Given no star is picked, when I submit, then "Pick 1 to 5 stars" shows by the stars; given the comment is over 500 characters, then "Keep the comment under 500 characters" shows by the comment. Nothing is sent.
- **AC5** Given I already rated in another tab (`409 already_rated`), then the page reloads and shows my first rating; given a network or 5xx error, then "Something went wrong. Try again." shows and my stars and comment are kept.

## Business rules
- Both give 1 to 5 stars and an optional comment (workflow.md section 2, step 7).
- Only the client and the hired worker rate, only while Done (workflow.md section 2, Job lifecycle).

## UI notes
- Section near the top of the request page and the worker job page, using the existing `Stars` component. The picked value must be exposed to assistive technology, not only by colour (see BUG-0050), and work with the keyboard on web.
- Copy: "Rate <first name>", "Comment (optional)", "Submit rating", banner "Rating sent".
- States: form, submitting (inputs disabled), sent, errors as in AC4 and AC5.

## Out of scope
- Showing the other side's rating (US-0090), API refusals (US-0089), closing and averages (US-0091), banner on the home (US-0093).
- Editing or deleting a rating, tags or photos on a rating.

## Test notes
- Seeded users: Ivana Nikolić +381600000203 and Jelena Petrović +381600000102 share the seeded Done job. Rating it uses up the seeded gate, so automated tests should create their own Done job.
- Edge cases: comment of only spaces counts as empty; emoji and line breaks; long names; changing the stars before submitting; Nikola (rejected) sees no form; dark mode and font scaling.

## Open questions
- none

## Decisions
- 2026-12-26 (Q4, Q5, Q6, Q11, decided by the human): own rating visible at once, comment at most 500 characters, no edit, answer and copy as written. The 14-day date in the form comes with US-0095.

## Dependencies
- Depends on US-0085 for new jobs; the seeded Done job allows building it earlier.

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
