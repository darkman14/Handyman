---
id: US-0092
title: See rating averages on my profile and on bids
epic: E07
feature: F07.2
status: ready
---

## Story
As a worker or a client, I want to see my own rating, and as a client the current rating of each bidder, so that I know where I stand and whom to trust.

## Acceptance criteria
- **AC1** Given my jobs have closed with ratings, when I open Profile as a worker or a client, then "Rating" shows my average with one decimal and the count, such as "★ 4.5 (12)"; `GET /api/me` contains both numbers.
- **AC2** Given I have no counted ratings, also when someone rated me but the job is still Done, then "Rating" shows "No ratings yet".
- **AC3** Given Jelena's job with Ivana has just closed with 5 stars for Jelena, when Ana loads her request with Jelena's bid, then the bid card shows the new average and count.
- **AC4** Given a worker loads Open jobs, a job page or My bids, then no client rating average or count is in the JSON.

## Business rules
- Both rating averages update when a job closes (workflow.md section 2, Job lifecycle).
- Bids shown to the client carry the worker's name and rating (workflow.md section 2, Address visibility).

## UI notes
- Profile: a "Rating" row after "Role", same format as the bid card, with an accessible label such as "Rating 4.5 of 5, 12 ratings". Not shown for admins.
- The profile must reload the number after a rating closes a job.

## Out of scope
- Client ratings for workers (epic Q8), a public worker page, a list of received comments, sorting bids by rating.

## Test notes
- Seeded users: Jelena +381600000102 and Ivana +381600000203 (no ratings on a fresh seed), Ana +381600000201 (sees Jelena's bid).
- Edge cases: 5, 4 and 4 stars show 4.3; an automatic 5 counts in the average; a single rating; same number on profile and bid card; font scaling.

## Open questions
- none

## Decisions
- 2026-12-26 (Q8, decided by the human): workers don't see client ratings in the MVP.
- 2026-12-26 (Q3, decided by the human): automatic ratings count in the average and the count like any other; no separate number is shown.

## Dependencies
- Depends on US-0091 and US-0095. Uses US-0025 (profile) and US-0062 (bid cards).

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
