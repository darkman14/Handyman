---
id: US-0095
title: A missing rating is given automatically after 14 days
epic: E07
feature: F07.2
status: done
---

## Story
As a client or a worker whose other side never rates, I want the job to close by itself after 14 days, so that my rating counts and my address isn't shared forever.

## Acceptance criteria
- **AC1** Given a job became Done 14 days ago and Jelena rated but Ivana didn't, when the automatic rating runs, then Ivana's rating of Jelena is stored with 5 stars, the comment "Automatically rated: no rating was left within 14 days." and an automatic flag, and Jelena's own rating is unchanged. If neither rated, both ratings are created this way. A job Done for less than 14 days is not touched.
- **AC2** Given that happened, then the job is Closed with a close time, both averages and counts update once, the address and phones are hidden as on any Closed job, and neither person gets `rating_pending` or the home banner for it.
- **AC3** Given either person opens the closed job, then both ratings show; an automatic one has its stars, the label "Automatic" and the comment, the same for both people, and the JSON marks which ratings are automatic.
- **AC4** Given the run happens again, in two API instances at once, or at the same moment as a person's own rating, then each side has exactly one rating and the averages count once; the person's request answers `200` with their own stars, or `409 already_rated` if the automatic one was first. Repeated at least 20 times in the test.
- **AC5** Given I owe a rating, when I open the form, then it says "If you don't rate by <date>, we'll give 5 stars for you."; after I rate, the waiting text says I'll see the other rating by that date at the latest.

## Business rules
- 14 days, 5 stars, a comment that says it was automatic (E07 Q3, decided 2026-12-26). Counted from the moment the job became Done, to the second, in UTC.
- An automatic rating counts as a rating for the reveal, the close, the averages and the gate (E07 Q3, Q4).
- A rating can't be changed afterwards, also not an automatic one (E07 Q5).

## Constraints from the tech lead
- A background service inside the API, no message broker (workflow.md section 1, Background work).
- Safe to repeat and safe with several API instances; it takes the same per-job lock as every other change to the job.
- The clock can be replaced in tests; no test waits for real time.

## UI notes
- Label "Automatic" next to the stars, readable by screen readers, not only a colour. The date uses the app's existing date format in the device's time zone.
- The app decides on the label by the flag, never by the comment text.

## Out of scope
- Reminders before the date (E08), changing the 14 days or the stars in an admin screen, showing the share of automatic ratings on profiles.

## Test notes
- The run happens at least once an hour. After the API was down it catches up on everything overdue. One job that fails doesn't stop the others and is tried again on the next run.
- Seeded users: Ivana +381600000203 and Jelena +381600000102, on Done jobs the test creates with a moved clock.
- The seeded Done job is finished about 3 days before seeding, so it closes by itself about 11 days later. Existing tests and e2e specs that rely on the seeded gate must create their own Done job.
- Edge cases: one second before and exactly at 14 days; more overdue jobs than one batch; two overdue jobs of the same worker (both counted); one or both sides blocked; Assigned, Closed and Cancelled jobs never touched; a user typing exactly the automatic comment is not flagged.

## Open questions
- Epic Q14 (runs also when a side is blocked), Q15 (date in the form, same look for both), Q16 (jobs already Done, including seeded ones).

## Decisions
- 2026-12-26 (Q3, decided by the human): automatic rating after 14 days with the top grade and a comment that it was automatic.

## Dependencies
- Depends on US-0088, US-0090 and US-0091.

## API contract
No new endpoints, no new error codes. The automatic run is a background service with no HTTP surface. Contract changes (decisions follow epic Q14/Q15/Q16 recommendations):

- `RatingResponse` (inside `myRating` / `otherRating`, unchanged): `{ stars, comment, isAutomatic }`. An automatic rating has `isAutomatic: true`, stars 5 and the fixed comment; the app labels "Automatic" by the flag only. Same JSON for both people (AC3).
- New field `ratingDueAt` (ISO 8601 UTC, `finished_at + 14 days`, to the second) on:
  - `ClientJobResponse` (GET /api/jobs/mine items, GET /api/jobs/{id}, POST /api/jobs, hire answer),
  - `WorkerJobResponse` (GET /api/jobs/{id}), only for the hired worker.
  - Present only while the job status is `done`; the key is absent (never null) for every other status, so after the automatic close it disappears and the ratings show instead. Use it for the form text (AC5: "If you don't rate by <date>, we'll give 5 stars for you.") and for the waiting text after rating. Same value for both sides.
- Q14: the run also closes jobs where a side is blocked; Q16: jobs already Done (also seeded) are counted from `finished_at`, so `ratingDueAt` is set for them too (can be in the past until the next run).
- Rating endpoint: `POST /api/jobs/{id}/rating` unchanged. If the automatic rating was stored first, it answers `409 already_rated` (AC4).

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): US_0095_AutomaticRatingTests AC1_* (own rating kept, both missing, exactly 14 days vs one second before, blocked sides, untouched statuses); US_0095_QaAdversarialTests One_microsecond_before_14_days_is_not_overdue, Own_rating_after_the_due_moment_but_before_the_run_is_accepted_as_a_normal_rating; live on 5080 with the real service (client rated 2, worker missing: auto 5 stars + comment + flag, own rating unchanged; neither rated: both auto; job 3 min short of 14 days untouched, closed by the next run when due) | n/a (no UI) |
| AC2 | pass (api): AC2_* tests, Averages_add_to_the_existing_ratings_of_the_people, Blocked_user_gets_the_rating_counted...; live: Closed with closed_at, rating_sum/count moved once per ratee, worker view has no house number, client can post again (no rating_pending) | n/a here; the closed job shows no form and no due text (covered by AC3 tests) |
| AC3 | pass (api): AC3_Both_people_see_both_ratings_with_the_same_automatic_flags, AC3_A_person_typing_exactly_the_automatic_comment_is_not_flagged, A_person_typing_the_automatic_comment_does_not_stop_the_other_side...; live: client and worker JSON mirror each other, isAutomatic true only on the system rating | pass: us-0095 "AC3 both automatic", "AC3 one rated, other automatic", "AC3 label follows the flag", "AC3 phone width and dark mode", "AC3 desktop width" |
| AC4 | pass (api): AC4_* (25-round person vs run, 5 rounds of 3 runners), Both_people_rating_at_the_same_moment_as_two_runs_give_each_side_exactly_one_rating (20 rounds), After_the_automatic_close_every_try_to_rate_is_409_already_rated_or_404; full suite 1650 green | n/a (API concurrency) |
| AC5 | pass (api part): RatingDueAt_* tests (finished+14 d for client and hired worker, same value, absent for assigned/cancelled/closed, strangers, admin, rejected worker), live ratingDueAt present while done and absent after the auto close | pass: us-0095 "AC5 the form says the due date in the device time zone...", "AC5 keyboard and phone width..." |

## Dev notes
- Backend: `Features/Jobs/AutoRating.cs` holds `AutoRatingRunner` (one pass, batches, own transaction + `JobLock.Take` per job, failed jobs skipped for the rest of the pass and retried next run) and `AutoRatingService` (BackgroundService: first run after `AutoRating:StartupDelay` default 30 s, then every `AutoRating:Interval` default 1 h; `AutoRating:Enabled`, `AutoRating:BatchSize` default 100). Domain: `Job.AddAutomaticRatings`, `Job.IsRatingOverdue`. Averages shared with RateJob via `RatingAverages.Apply`. Clock is `TimeProvider` (tests replace it with `TestClock`; `ApiFactory` disables the service and exposes `factory.Clock`).

- e2e `us-0095-automatic-rating.spec.ts` needs the dev API started with `AutoRating__Interval=00:01:00 AutoRating__StartupDelay=00:00:10 ./scripts/dev-up.sh --yes` (the real service closes the fixtures); restart without those variables afterwards. Run it after, not together with, the US-0088 and US-0090 specs.
