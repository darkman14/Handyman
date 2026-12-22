---
id: US-0071
title: Only approved workers can see open jobs and bid
epic: E05
feature: F05.1
status: in-progress
---

## Story
As a client letting a stranger into my home, I want only workers an admin has approved to see my request and bid on it, so that I can trust whoever shows up at my door.

## Acceptance criteria
- **AC1** Given I am Stefan (worker, pending approval), when I call `GET /api/jobs/open` or `POST /api/jobs/{id}/bids` with a valid body on a job in my trade and neighborhood, then the API answers `403` with code `worker_not_approved` (decision Q1) and no bid is created. In the app my home shows only the banner "Your profile is waiting for approval. You'll see jobs once an admin approves it." and no Open jobs section.
- **AC2** Given an approved worker who changes trades or coverage and so goes back to pending (US-0027), when they call `GET /api/jobs/open` or `POST /api/jobs/{id}/bids`, then they get `403 worker_not_approved`; when the test sets `approved_at` again, then the list works and shows jobs for the new trades and coverage.
- **AC3** Given a client (Ana) or the admin, when they call `GET /api/jobs/open`, `POST /api/jobs/{id}/bids`, `GET /api/bids/mine` or `DELETE /api/bids/{id}`, then the API answers `403 not_allowed` and nothing changes. The client home has no Open jobs or My bids; opening those routes directly (web) goes back to the home with no error page.
- **AC4** Given a signed-in user with no profile (+381600000301), when they call any of the four endpoints, then the answer is `404 profile_missing` and the app goes to onboarding. Given a blocked worker (Marko with `blocked_at` set by the test), the answer is `403 user_blocked` and the app shows the blocked screen.
- **AC5** Given no token, an expired token or a token with an invalid `sub`, when any of the four endpoints is called, then the answer is `401` with code `unauthorized`. A pending worker with an invalid bid body gets `403 worker_not_approved`, not `400` (check order).

## Business rules
- A worker sees only open jobs ... only after admin approval (workflow.md section 2). Slice 3 carried "worker without approval can't list jobs" into slice 5 (workflow.md section 7).
- Check order: `401` → `403 user_blocked` → `404 profile_missing` → `403 not_allowed` → `403 worker_not_approved` → `409 rating_pending` (bids) → `400` body/cursor (E05 rules; E04 US-0059).
- One role per user, fixed once the profile exists (E03 Q2).
- A pending worker may still use `GET /bids/mine` and `DELETE /bids/{id}` (decision Q1), so a re-pending worker can follow and withdraw earlier bids.

## UI notes
- Pending worker home: greeting, existing pending banner, My bids (US-0075; usually empty), Profile, Sign out. No Open jobs section and no error.
- If `GET /api/jobs/open` answers `403 worker_not_approved` while the app thought the worker was approved (approval cleared meanwhile), the Open jobs section is replaced by the pending banner after refetching `GET /api/me`; the bid form shows the same banner text on submit.

## Out of scope
- Admin approving workers (E10). Tests set and clear `approved_at` themselves and restore seeded rows.
- What happens to a re-pending worker's existing active bids (they stay; admin topic for E10).

## Test notes
- Seeded users: Stefan Ilić +381600000104 (pending; Painting, Carpentry; Vračar: the test posts a Painting job in a Vračar neighborhood so Stefan would match), Marko +381600000101 (re-pending via US-0027 flow or `approved_at` cleared by the test; blocked case), Ana +381600000201, Admin +381600000999, no-profile +381600000301..303.
- Edge cases: blocked pending worker gets `user_blocked`, not `worker_not_approved`; client with invalid body gets `not_allowed`, not `400`; bid count of the job unchanged after every refused call; a worker approved while the app is open sees Open jobs after refresh.

## Open questions
- none

## Decisions
- 2026-12-21 (Q1, decided by the human): a pending or re-pending worker gets `403 worker_not_approved` on `GET /jobs/open` and `POST /jobs/{id}/bids`; the app shows the existing approval banner. `GET /bids/mine` and `DELETE /bids/{id}` stay allowed for them. The tech lead adds `worker_not_approved` to the workflow.md section 4 error list.

## Dependencies
- Depends on US-0069 (`GET /jobs/open`), US-0072 (`POST /jobs/{id}/bids`), US-0075 (`GET /bids/mine`), US-0076 (`DELETE /bids/{id}`); deliver after them or extend each as they land. Uses US-0021 (`profile_missing`), US-0002 (blocked), US-0027 (re-pending).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Pending_worker_cannot_list_or_bid...; live Stefan 403 worker_not_approved on both) | pass (us-0071 spec: "AC1 a pending worker sees only the banner and My bids, no Open jobs; the API answers 403 worker_not_approved and creates nothing") |
| AC2 | pass (US_0069_to_0076_OpenJobsAndBidsTests.A_worker_sent_back_to_pending_is_refused_until_approved_again) | pass (us-0071 spec: "AC2 an approved worker sent back to pending sees the banner after refresh; approved again the list works") |
| AC3 | pass (US_0069_to_0076_OpenJobsAndBidsTests.Clients_and_admins_are_not_allowed_on_all_four_endpoints, US_0069_to_0076_QaAdversarialTests.Check_order_...; live Ana, Petar and admin 403 not_allowed) | pass (us-0071 spec: "AC3 clients and the admin get 403 not_allowed; their homes have no Open jobs or My bids; the bid route goes back home") |
| AC4 | pass (US_0069_to_0076_OpenJobsAndBidsTests.No_profile_is_404..., US_0069_to_0076_QaAdversarialTests.Check_order_...; live 301 profile_missing) | pass (us-0071 spec: "AC4 no profile: 404 profile_missing and onboarding; blocked worker: user_blocked and the blocked screen") |
| AC5 | pass (US_0069_to_0076_OpenJobsAndBidsTests.No_token_is_401_on_all_four_endpoints, US_0069_to_0076_QaAdversarialTests.Garbled_expired_wrong_key_and_bad_sub_tokens_are_401_on_all_four_endpoints; live garbled and empty bearer 401). Note: the API on port 5080 answered 401 to valid dev tokens (issuer setting of that process, see BUG-0071 note); live checks ran on a copy of the same build on another port | pass (us-0071 spec: "AC5 no token or a garbled token is 401 unauthorized on all four endpoints") |

## Dev notes
