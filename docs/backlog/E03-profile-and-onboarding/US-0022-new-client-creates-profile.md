---
id: US-0022
title: New client creates a profile
epic: E03
feature: F03.1
status: done
---

## Story
As a client with a broken dishwasher who just signed in for the first time, I want to tell Handyman my name in one quick step, so that I can get on to posting my repair and workers know who they are dealing with.

## Acceptance criteria
- **AC1** Given I have no profile and chose "I need something fixed", when I enter my name ("Ana Marković") and tap "Create profile", then `PUT /api/me` creates a client profile with that name and the phone number I signed in with, and I land on the home screen, which greets me with "Hi Ana Marković".
- **AC2** Given I saved my client profile, when I reload the app or sign in again on another device, then `GET /api/me` returns `200` with my id, phone, role `client` and name, and I go to the home screen, not onboarding.
- **AC3** Given the name is empty or only spaces, or shorter than 2 or longer than 60 characters after trimming, when I submit, then the app shows "Enter your name" on the field and nothing is saved; and when the same body is sent straight to `PUT /api/me`, the API answers `400` `validation_failed` naming `name`, and no profile is created.
- **AC4** Given a call to `PUT /api/me` that asks for role `admin`, an unknown role, or no role when no profile exists yet, when it is sent, then the answer is `400` `validation_failed` naming `role`, and no profile is created. Given a client body that also carries trades or covered areas, then the answer is `400` `validation_failed` naming the field (clients have no trades or coverage).
- **AC5** Given I tap "Create profile" twice quickly, or the same `PUT /api/me` is sent twice, when both arrive, then there is exactly one profile for me and both calls succeed with the same profile. Given a blocked user calls `PUT /api/me`, then the answer is `403 user_blocked` and nothing is saved.

## Business rules
- `PUT /me` creates or updates the profile (workflow.md section 4); the user id is the Supabase auth user id (`sub`) and the phone comes from sign-in, never from the request body (workflow.md section 1, Auth; section 3 `users`).
- One role per user, client or worker; admin is never self-assigned (E01 decision 2026-11-10; admin is seeded or set by the platform).
- Name is required, trimmed (leading and trailing spaces removed before checking and storing), 2 to 60 characters, any letters.
- Clients give no home neighborhood in E03; it is asked in E04.
- Validation lives in the API and answers `400 validation_failed` with per-field errors (US-0017); the app's checks are only for quick feedback.
- Blocked users get `403 user_blocked` (workflow.md section 2).

## UI notes
- Onboarding client step: title "About you", field "Your name" (autofocus, name autocomplete), primary button "Create profile" with a loading state, "Back" to the role choice, "Sign out" stays available.
- Field error "Enter your name", announced and tied to the field (as BUG-0022 fixed for phone).
- Enter key submits on web (as BUG-0020 fixed for sign-in).
- Server error on save: "Something went wrong. Try again." near the button; the typed name is kept.
- Home after onboarding: "Hi {name}" replaces today's "Signed in" line; the rest of the home placeholder stays until E04 ("Post request" comes there).
- Strings in `src/i18n/en.ts` (`onboarding` group); `src/ui` components and `theme.ts` tokens only. Saving uses a TanStack Query mutation in `src/features`; afterwards the profile query (a `useAuthedQuery` hook) is refreshed.

## Out of scope
- Home neighborhood for clients (asked in E04).
- Editing the name later (US-0026).
- Store referral code on the profile (E09: attached to the first job).
- Surname as a separate field, email, profile photo.

## Test notes
- Seeded users: a test number with no profile, +381600000301 to +381600000303 (US-0021, Prerequisites and test data); Ana Marković +381600000201 for AC2 reload (already has a profile); Petar Stojanović +381600000204, not blocked in the seed: tests set and clear `blocked_at` themselves or mock a 403.
- Update tests that look for "Signed in" on the home screen (US-0010 AC1 Jest and e2e): the home now greets by name.
- Edge cases: names with Serbian letters (Đorđević, Čubura-style č, ć, š, ž) and with an apostrophe or hyphen survive the round trip; leading/trailing spaces are trimmed; 1, 2, 60 and 61 characters; a name of only emoji; very long body; the body sets `phone` or `id` (ignored or rejected, never stored); a token with no phone claim; `PUT /api/me` with no token (`401`).

## Open questions
- none

## Decisions
- 2026-12-04 (Q2): once a profile exists the role can't change; a different role answers `400 validation_failed` naming `role` (US-0026 AC4); onboarding warns "You can't change this later." (US-0021 AC1).
- 2026-12-04 (Q3): name required, trimmed, 2 to 60 characters (AC3).
- 2026-12-04 (Q4): no client home neighborhood in E03; it is asked in E04.

## Dependencies
- Depends on US-0021 (onboarding screen and role choice) and US-0002 (caller id from `sub`, `403 user_blocked`).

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
| AC1 | pass: US_0022_to_0027_ProfileTests.Client_is_created_with_trimmed_name_and_phone_from_token, Names_with_serbian_letters_apostrophes_and_hyphens_round_trip, Body_phone_id_and_approved_are_ignored | pass: us-0022 `AC1 name only, Enter submits, creates a client profile...`, `AC1 clicking the button works like Enter; name is trimmed...` |
| AC2 | pass: US_0022_to_0027_ProfileTests.Client_is_created_with_trimmed_name_and_phone_from_token (GET /me after create), Get_me_returns_only_the_callers_own_profile | pass: us-0022 `AC2 after saving, reload and signing in again go to home...`, `AC2 a seeded client (Ana) reloads to home...`, `AC2 ... browser Back button never shows onboarding again` |
| AC3 | pass with defects: US_0022_to_0027_ProfileTests.Name_too_short_empty_or_missing_is_400_name_and_creates_nothing, Name_length_boundaries_2_and_60_pass_61_fails, Name_of_only_emoji_or_digits_is_refused...; FAIL on NUL char (BUG-0046, 500) and zero-width/newline (BUG-0047): US_0022_to_0027_QaAdversarialTests.Name_with_a_nul_character_is_a_400_not_a_500, Name_made_only_of_zero_width_or_control_characters_beside_one_letter_is_refused | pass for the app check (5 tests `AC3 empty / only spaces / 1 character / 61 characters / 61 after trimming`, `AC3 the error clears after a valid name...`); fail for a server 400 on name (BUG-0049, low): `AC3 a server 400 on name ... is shown on the name field` (expected failure) |
| AC4 | pass: US_0022_to_0027_ProfileTests.Create_with_missing_admin_or_unknown_role_is_400_role_and_creates_nothing, Client_sending_bio_trades_or_areas_is_400_naming_each_field; US_0022_to_0027_QaAdversarialTests.Client_sending_empty_bio_or_empty_arrays_is_still_400, Role_is_matched_ignoring_case_and_padding_but_never_admin | pass: us-0022 `AC1 name only...` (body is exactly role and name), `AC4 a failed save (5xx or network error)...`, `AC4 a 400 naming role (mocked)...` |
| AC5 | pass: US_0022_to_0027_ProfileTests.Repeated_identical_put_gives_the_same_profile_and_one_row, Concurrent_first_calls_create_exactly_one_profile_and_all_succeed, Blocked_user_gets_403_user_blocked_and_nothing_is_saved; US_0022_to_0027_QaAdversarialTests.Two_first_calls_with_different_roles_give_one_profile_and_one_400_naming_role, Blocked_caller_without_a_profile_cannot_create_one (live: 12 parallel first PUTs = 1 profile). Note: seeded Petar +381600000204 is not blocked in the seed (blocked_at empty); blocked state was set by SQL on a test number | pass: us-0022 `AC5 double click on Create profile sends one request...`, `AC5 Enter pressed twice quickly...`, `AC5 a really double-clicked real save...`, `AC5 ... two tabs...`, `AC5 a blocked user ... 403 user_blocked` |

## Dev notes
- Backend (US-0022 to US-0027): phone comes from the token claim `phone` (digits, stored as +digits); a token without it gets 401 on create only. Name length counts Unicode characters (an emoji is one) and needs at least one letter. Saves of one user are serialized with a Postgres advisory lock, so concurrent first calls give one profile. Admin may rename itself (role omitted or equal), never gets worker fields. Bio omitted = unchanged, "" clears it (GET returns null).
