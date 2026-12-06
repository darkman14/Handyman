---
id: US-0025
title: See my profile
epic: E03
feature: F03.3
status: done
---

## Story
As a client or worker, I want to see what Handyman knows about me, and as a worker whether I have been approved, so that I can check my details are right and understand why I don't see jobs yet.

## Acceptance criteria
- **AC1** Given I am a signed-in client (Ana), when I open "Profile" from the home screen, then I see my name, my phone number in the app's display format and "Client", with a loading state while it loads.
- **AC2** Given I am an approved worker (Marko), when I open my profile, then I see my name, phone, "Worker", my bio, my trades in the fixed trade order (Electrical, Heating & AC), my covered neighborhoods grouped by municipality (shown as "All of Novi Beograd" and "All of Zvezdara", because he covers every neighborhood of both), and the status "Approved".
- **AC3** Given I am a worker waiting for approval (Stefan), when I open my profile or the home screen, then the profile shows the status "Waiting for approval" and the home shows "Your profile is waiting for approval. You'll see jobs once an admin approves it."; an approved worker (Marko) and a client (Ana) never see that home message. The same applies to a worker who was approved and went back to pending after changing trades or coverage (US-0027).
- **AC4** Given any signed-in user with a profile, when `GET /api/me` is called, then it returns only the caller's own profile (id, phone, role, name, and for workers bio, approval state, trades and covered neighborhoods), and nothing about other users; clients get no worker fields.
- **AC5** Given loading the profile fails (`5xx` or network error), when I open the profile, then I see "Something went wrong. Try again." with "Try again"; `401` and `403 user_blocked` behave as in US-0010.

## Business rules
- `GET /me` returns the caller's profile (workflow.md section 4); roles and approval live in `app.users` and `worker_profiles` (workflow.md section 3).
- A worker sees open jobs only after admin approval (workflow.md section 2): the pending state is shown so the worker knows why.
- Approval state comes from `worker_profiles.approved_at` (workflow.md section 3): set = "Approved", empty = "Waiting for approval". An approved worker who changes trades or coverage is pending again (US-0027) and is shown exactly like a new pending worker.
- Coverage is stored at neighborhood level (workflow.md section 1); "All of <municipality>" is only a display summary, worked out from the stored neighborhoods.
- The profile query is a protected `useAuthedQuery` hook shared with the home screen and onboarding check (one cache entry, no extra calls).

## UI notes
- Home gets a "Profile" entry (button or header action with `accessibilityLabel` "Profile").
- Profile screen title "Profile". Sections: "Name", "Phone", "Role"; for workers also "About your work" (shows "Not added yet" when empty), "Trades", "Where you work", "Status" ("Approved" or "Waiting for approval").
- Coverage list: municipality heading, then its neighborhoods; when every neighborhood of a municipality is covered, one line "All of <municipality>".
- "Edit profile" button appears here (US-0026) and "Change trades and coverage" for workers (US-0027); until those stories ship they are not shown.
- States: loading, error with "Try again", success. No empty state (a profile always exists here; without one the user is in onboarding, US-0021).
- Strings in `src/i18n/en.ts` (`profile` group); `src/ui` components and `theme.ts` tokens only.

## Out of scope
- Editing anything (US-0026, US-0027).
- Rating average and number of ratings (E07).
- Seeing another user's profile (worker profile on a bid comes with E05/E06).
- Admin-specific profile content.

## Test notes
- Seeded users: Ana Marković +381600000201 (client), Marko Jovanović +381600000101 (approved worker, Electrical + Heating & AC, Novi Beograd + Zvezdara), Jelena Petrović +381600000102 (approved, Vračar + Zvezdara), Stefan Ilić +381600000104 (pending, Painting + Carpentry, Vračar), Admin +381600000999 (role admin: app shows the generic home and a profile with name, phone and "Admin").
- Edge cases: Serbian letters in names and neighborhoods; a worker covering only some neighborhoods of a municipality (no "All of" line); Stefan approved directly in the database, then pull to refresh or reload (message gone, status "Approved"); Marko's `approved_at` cleared directly in the database, then reload (status "Waiting for approval" and the home message; restore it afterwards); phone and desktop widths; screen reader reads sections in order; `GET /api/me` for a client contains no `bio`, `trades` or coverage.

## Open questions
- none. Its worker data comes from US-0023 and US-0024, which are `draft`.

## Decisions
- 2026-12-04 (Q5): re-approval is kept; a worker sent back to pending by a trades/coverage change shows "Waiting for approval" here and the pending message on home (AC3).

## Dependencies
- Depends on US-0022 (client profile in `GET /api/me`), US-0023 (worker fields) and US-0024 (coverage). Uses seeded worker data from US-0005.

## API contract
Endpoints (both under `/api`, signed in, no role policy; blocked callers get `403 user_blocked`, no/invalid token `401`):

**GET /api/me** -> `200 MeResponse`; `404 profile_missing` when the caller has no profile yet. Only the caller's own profile.
```
MeResponse { id: uuid, phone: string, role: "client"|"worker"|"admin", name: string,
             worker: MeWorkerResponse | null }          // null for clients (and admin)
MeWorkerResponse { bio: string | null, approved: boolean,   // approved = approved_at set
                   trades: [{ id: int, name: string }],     // same order as GET /api/trades
                   areas:  [{ id: int, name: string, parentId: int, parentName: string }] }
```
`areas` are neighborhoods only, ordered by `parentName` then `name` (Serbian Latin); the app derives "All of <municipality>" by comparing with `GET /api/areas?parentId=`.

**PUT /api/me** (create or update) body `SaveMeRequest { role?: string, name?: string, bio?: string, tradeIds?: int[], areaIds?: int[] }` -> `200 MeResponse` (the saved profile; same status for create, update and a repeated identical call). `phone`, `id`, `approved` in the body are ignored.
- `role`: required when no profile exists ("client" or "worker"; admin/unknown/missing -> 400 `role`). With a profile it may be omitted or equal to the stored role; a different one -> 400 `role`.
- `name`: trimmed, 2 to 60 characters, else 400 `name`.
- `bio` (worker only): optional, max 500 characters, else 400 `bio`; a client sending `bio` -> 400 `bio`.
- `tradeIds` (worker): at least one, all known trade ids, duplicates stored once, else 400 `tradeIds`. A client sending `tradeIds` -> 400 `tradeIds`.
- `areaIds` (worker): at least one, all ids of neighborhoods (not municipality/city/unknown), duplicates stored once, else 400 `areaIds`. A client sending `areaIds` -> 400 `areaIds`.
- Update of a worker: sent `tradeIds`/`areaIds` replace the stored sets completely (all or nothing); when omitted they stay unchanged (name/bio-only edit). Approval is cleared only if the stored trade set or area set actually differs after the save; name/bio changes never touch it. New workers start not approved.
- Errors: `400 validation_failed` with `errors: { "<field>": [messages] }` (field names exactly `role`, `name`, `bio`, `tradeIds`, `areaIds`), `401`, `403 user_blocked`. Failed save changes nothing.

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass: US_0022_to_0027_ProfileTests.Client_is_created_with_trimmed_name_and_phone_from_token (id, phone, role, name, worker null); live Ana GET /me | pass: us-0025 `AC1 Ana opens Profile from home...`, `AC1 sections come in order...`, `AC1 while the profile loads...`, `AC1 direct URL and reload on /profile...` |
| AC2 | pass: live Marko GET /me: Electrical + Heating and AC in trade order, 10 neighborhoods of Novi Beograd and Zvezdara ordered by parentName, approved true; US_0022_to_0027_ProfileTests.Areas_are_returned_with_municipality_sorted_by_parent_name_then_name | pass: us-0025 `AC2 Marko (approved)...`, `AC2 Nikola: Serbian letters...`, `AC2 a worker covering only some neighborhoods...`, `AC2 a worker without a bio...` |
| AC3 | pass (api part): US_0022_to_0027_ProfileTests.Get_me_shows_approval_state_from_approved_at (set/clear approved_at); live Stefan approved=false | pass: us-0025 `AC3 Stefan (pending)...`, `AC3 approval changed directly in the database shows after a reload...` (own test worker, no seeded row touched) |
| AC4 | pass: US_0022_to_0027_ProfileTests.Get_me_returns_only_the_callers_own_profile, Get_me_without_profile_is_404_profile_missing, Put_and_get_without_token_are_401; US_0022_to_0027_QaAdversarialTests.One_users_save_never_touches_another_users_profile, Get_me_exposes_only_the_documented_fields_for_each_role (client has worker null, no bio/trades/areas) | pass: us-0025 `AC4 GET /api/me returns only the caller...`, `AC4 the Admin sees the generic home...` |
| AC5 | n/a for api (error UI); API side: 401 without/invalid token and 403 user_blocked verified (US_0022_to_0027_ProfileTests.Blocked_user_gets_403_user_blocked_and_nothing_is_saved) | pass: us-0025 `AC5 a 5xx and a network error show...`, `AC5 403 user_blocked shows the blocked screen, 401 sends the user back to sign-in` |

## Dev notes
