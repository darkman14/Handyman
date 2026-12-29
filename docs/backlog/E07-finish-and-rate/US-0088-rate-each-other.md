---
id: US-0088
title: Client and worker rate each other after the work
epic: E07
feature: F07.2
status: done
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
Shared by US-0088 (send), US-0089 (refusals), US-0090 (reveal) and US-0091 (close, averages).

**`POST /api/jobs/{id}/rating`** (any signed-in client or worker; no body other than below)
- Request: `{ "stars": 1..5, "comment": string|null }`. Comment is trimmed, empty becomes null, max 500 characters.
- 200: the job in the caller's shape (`ClientJobResponse` for the client, `WorkerJobResponse` for the hired worker), same as finish/cancel. Status stays `done` after the first rating; becomes `closed` after the second.
- Check order: 401, 403 `user_blocked`, 404 `profile_missing`, 403 `not_allowed` (admin), 404 `job_not_found` (unknown, or caller is neither the client nor the hired worker, incl. rejected bidders), 409 `job_not_done`, 409 `already_rated`, 400 `validation_failed` with field errors `stars` (missing, not an integer, outside 1 to 5) and `comment` (over 500 after trim, wrong type).

**New fields on BOTH job shapes** (omitted from JSON when absent, never null):
- `myRating`: `{ stars: int, comment: string|null, isAutomatic: bool }`. Present once the caller has rated (job Done or Closed).
- `otherRating`: same shape. Present ONLY when both ratings exist (job `closed`).
- Worker shape only: `clientFirstName` (string). Present for the hired worker while the job is `done` or `closed` (stays after Closed hides `client` name and phone). Never for other workers or a rejected bidder, who never get `myRating`, `otherRating` or `clientFirstName` either.
- Client shape: the hired worker's first name is the first word of `workerName` on the accepted bid in `bids` (the accepted bid always stays in the list). No new field.

Page copy: "Rate <first name>" while `status = done` and no `myRating`; "waiting" text while `myRating` is present and `otherRating` is not.

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): US_0088 AC3 reload, US0090 Done shapes; worker gets clientFirstName while Done (US0090_Hired_worker_gets_the_client_first_name_while_Done...) | pass (`us-0088-rate-each-other.spec.ts`: "AC1 client", "AC1 worker", "AC1 right after Mark work as finished" x2, star picker mouse/keyboard, phone/dark, desktop, long name, rejected bidder). Space key does not pick a star: BUG-0104 (medium, open) |
| AC2 | pass (api): US_0088 AC2_Client/Worker_rating_answers_200, AC2_A_double_tap, AC2_The_ratee_comes_from_the_job | pass (`us-0088-rate-each-other.spec.ts`: "AC2 pick 4 stars ... double tap", "AC2 worker ...", "AC2 comment with emoji and line breaks") |
| AC3 | pass (api): US_0088 AC3_After_a_reload_my_rating_is_still_there | pass (`us-0088-rate-each-other.spec.ts`: "AC3 client ...", "AC3 worker ...", reload; gate test: post and bid work again after rating) |
| AC4 | pass (api): n/a for API; server side US_0089 AC2 matrix (400 naming stars/comment) | pass with a low bug (`us-0088-rate-each-other.spec.ts`: "AC4 no star picked", "AC4 comment over 500", "AC4 only spaces"); 300 emoji wrongly refused: BUG-0105 (low, open) |
| AC5 | pass (api): US_0088 AC5_A_second_rating_..._409_already_rated; US0089_AC2_Odd_bodies_never_5xx | pass (`us-0088-rate-each-other.spec.ts`: "AC5 409 already_rated from a second tab", "AC5 a 500 and then a network failure") |

## Dev notes
