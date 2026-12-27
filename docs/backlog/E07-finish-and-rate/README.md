---
id: E07
title: Jobs end cleanly and both sides rate each other
slice: 7
status: draft
---

## Goal
Every request reaches an end. Ana cancels a request she no longer needs, Jelena cancels a job she was hired for but can't do, or, once the dishwasher is repaired, either of them marks the work as finished. Both then give 1 to 5 stars and an optional comment. Neither sees the other's rating until both are in; then the job closes, the ratings are revealed and both averages update, so the next client comparing bids can trust "★ 4.5 (12)". Whoever still owes a rating can't post or bid until they give it, and the app now says so up front with a way to do it. If someone hasn't rated 14 days after the job was finished, the system gives 5 stars for them, clearly marked as automatic, so no job stays open forever.

Already built that this epic uses (don't rebuild):
- Domain methods `Job.Cancel()`, `Job.Finish(now)`, `Job.AddRating(...)` with codes `job_not_cancellable`, `job_not_assigned`, `job_not_done`, `already_rated`, `invalid_stars` (E01, US-0013, US-0014). No endpoint calls them yet.
- The per-job lock `JobLock`, taken first by hire, new bid and withdraw (E06, US-0079).
- The rating gate in `POST /api/jobs` and `POST /api/jobs/{id}/bids`: `409 rating_pending`, checked before the body, counting only the caller's own missing rating on Done jobs (US-0060, US-0074). The app shows it only after submit.
- Visibility by status: full address and phones while Assigned or Done, street only and no phone when Closed or Cancelled (US-0081, US-0082).
- Worker rating average and count on the client's bid cards ("★ 4.5 (12)" / "No ratings yet"); nothing updates the numbers yet (US-0062).
- Status labels "Finished", "Closed", "Cancelled", and "Job cancelled" for an active bid on a cancelled job (US-0057, US-0075).
- Seed: Ivana's Done job with Jelena, no ratings, so both owe one.

## Success measure
- On a fresh seed Ivana and Jelena each go from the home banner to a submitted rating in under a minute; the job then shows "Closed" with both ratings, and Ivana can post and Jelena can bid again.
- API tests prove: two ratings sent at the same moment always close the job (BUG-0010); a cancel or finish racing any other action gives one consistent result; the other side's rating never appears in a response before both exist; no job stays Done for more than 14 days and an hour while the API is running.
- In the pilot: share of hired jobs that are finished or cancelled within 7 days, and who cancels; share of ratings given by people rather than automatically.

## Features
- F07.1 Finish or cancel a job
- F07.2 Rate each other
- F07.3 Rating gate in the app

## Rules for this epic
- **Check order.** As in E04 to E06: `401` → `403 user_blocked` → `404 profile_missing` → `403 not_allowed` (wrong role) → `400 validation_failed` (body) → `404 job_not_found` → state `409`.
- **Who may cancel.** From Open only the client. From Assigned the client or the hired worker. Either way the job becomes Cancelled for good, and both sides see who cancelled (Q1, Q13).
- **Not gated.** Finish, cancel and rating need neither worker approval nor a clear rating gate.
- **One change per job at a time.** Cancel, finish, rating and automatic rating line up with hire, bid and withdraw on the same job (US-0087, US-0091, US-0095).
- **Automatic rating.** 14 days after the job became Done, each missing rating is given by the system: 5 stars, a fixed comment, flagged as automatic. From then on it counts like any other rating: reveal, close, averages, gate (Q3).
- **Bids after a cancel.** Bid statuses don't change (E01, decided 2026-11-10). E06's "no active bid on a job that is not Open" is about hires; an active bid on a Cancelled job is expected and reads "Job cancelled".
- **No undo.** Cancelled and Closed are final; Done only moves to Closed.

## Out of scope
- Notifications. **Carry to E08:** job cancelled (to the other side and the bidders; urgent when a hired worker cancels), work finished ("Rate Ana"), a reminder before the 14 days run out, ratings revealed. Until then users see changes on refresh.
- Cancel reasons, cancellation fees or penalties, no-show handling, reopening a cancelled job.
- Editing or deleting a rating (also an automatic one), reporting a comment, public comments, reviews on a worker page.
- Admin view of ratings, revoking approval (E10).

## Suggested delivery order
US-0083 → US-0084 → US-0096 → US-0085 → US-0086 → US-0087 → US-0088 → US-0089 → US-0091 → US-0090 → US-0095 → US-0092 → US-0093 → US-0094.

Don't release to `main` with US-0085 but without US-0088 and US-0091: finishing a job would block both sides with no way to rate.

## Open questions (epic level)
New after the answers of 2026-12-26. Each has a recommendation; the stories are written as if it is accepted.
- **Q13 What happens when the hired worker cancels?** Recommendation: the job becomes Cancelled, as when the client cancels. The client sees "Jelena cancelled this job." and posts a new request if they still need help. No reason, no penalty, and no rating is owed; count worker cancels in the pilot. The alternative is to reopen the job for the other bidders, which means bringing rejected bids back with arrival windows that may have passed. (US-0096)
- **Q14 Does automatic rating also run when one side is blocked?** Recommendation: yes, for both sides, so the job closes and the address and phones are hidden again. Before that, the job doesn't count for the gate (Q7). (US-0095)
- **Q15 Do we tell people beforehand, and does the automatic rating look the same to both?** Recommendation: yes to both. The rating form names the date, and both sides see the 5 stars, the label "Automatic" and the same comment. (US-0095)
- **Q16 Does it apply to jobs already Done when it is released?** Recommendation: yes, counted from when each became Done. Consequence: in an environment that has been running for a while, such as shared test, the seeded Ivana and Jelena job closes by itself and no longer shows the gate, so tests must create their own Done job. (US-0095)

## Decisions
All answered by the human on 2026-12-26:
- Q1 (changed from the recommendation): anyone involved can cancel: the client from Open or Assigned, the hired worker from Assigned. No reason asked. A no-show is a cancel plus an admin report, not a separate status.
- Q2: a finish can't be undone and needs no confirmation from the other side; a dialog asks first.
- Q3 (changed from the recommendation): a side that hasn't rated 14 days after the job became Done is rated for automatically, with 5 stars and a comment that says it was automatic.
- Q4: I see my own rating at once and the other side's only when both exist; the API doesn't hint that the other side has rated. An automatic rating counts as a rating. Comments are visible only to the two people.
- Q5: comment optional, trimmed, at most 500 characters; no edit after submit.
- Q6: finish, cancel and rating answer `200` with the updated job in the caller's own `GET /api/jobs/{id}` shape. People who aren't part of the job get `404 job_not_found`. State codes `job_not_cancellable`, `job_not_assigned`, `job_not_done`, `already_rated` (also on a Closed job). Bad stars are `400 validation_failed` on `stars`. Added with Q1: a worker cancelling an Open job they can see gets `403 not_allowed`.
- Q7: a Done job whose other side is blocked doesn't count for the gate or the banner.
- Q8: workers don't see client ratings in the MVP; clients see their own average on their profile.
- Q9: a client can still hire a worker who lost approval after bidding. No change, no story.
- Q10: the hired bid on a cancelled job reads "Job cancelled"; a rejected bid stays "Not selected".
- Q11: race outcomes (US-0087) and copy accepted; the forms are replaced by the rating message while a rating is due.
- Q12: the worker sees the client's rating under the first name, "Ivana's rating", also when the job is Closed (US-0090).

## workflow.md changes (for the tech lead; the PO does not edit workflow.md)
- Section 2, Job lifecycle: the diagram arrow from Assigned to Cancelled is "client or hired worker cancels"; the Assigned row adds "Hired worker: finish, cancel" (Q1). The Done and Closed rows and step 7 add the automatic rating after 14 days (Q3).
- Section 2, Business rules: a Done job whose other side is blocked doesn't count for the rating gate (Q7); own rating at once, comments only to the two parties (Q4); on a Closed job the hired worker gets the client's first name with the rating, but no phone or full name (Q12).
- Section 3: `ratings` records whether a rating was automatic (Q3); `jobs` records who cancelled (Q1).
- Section 4: `POST /jobs/{id}/cancel` is for the client (Open or Assigned) or the hired worker (Assigned); answers and codes for `finish`, `cancel` and `rating`; add `job_not_cancellable`, `job_not_assigned`, `job_not_done`, `already_rated` to the error code list (Q6).
- Section 7, slice 7: add worker cancel and the automatic rating to the backend column and the required tests.
- Section 11: remove the no-show question (Q1).
