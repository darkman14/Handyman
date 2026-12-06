---
id: US-0021
title: New user is taken to onboarding instead of an error
epic: E03
feature: F03.1
status: done
---

## Story
As someone who just signed in to Handyman for the first time, I want to be taken straight to a short setup instead of an error message, so that I can start using the app without thinking something is broken.

## Acceptance criteria
- **AC1** Given I signed in with a number that has no Handyman profile (`GET /api/me` answers `404` with code `profile_missing`), when the app finishes loading, then I see the onboarding screen with the question "How will you use Handyman?", two choices, "I need something fixed" and "I fix things", and the warning "You can't change this later.", and I do not see "Something went wrong. Try again."
- **AC2** Given I have no profile, when I open any other signed-in screen directly (typed URL or deep link on web, back button, reload), then I am taken to the onboarding screen and the other screen's content never shows.
- **AC3** Given I am on the onboarding screen, when I tap "Sign out" and confirm, then I am signed out and see the sign-in screen, and nothing has been saved for my number.
- **AC4** Given I already have a profile (e.g. Ana), when I sign in or open the onboarding screen directly, then I go to the home screen and never see onboarding.
- **AC5** Given `GET /api/me` fails with anything other than `404 profile_missing` (another `404` code, `5xx`, network error), when the app loads, then I still see "Something went wrong. Try again." with "Try again" (US-0010 AC5), and a `403 user_blocked` still shows the blocked screen (US-0010 AC4), never onboarding.

## Business rules
- `GET /me` returns `404` with code `profile_missing` after the first sign-in (workflow.md section 4). Only that code means "no profile"; the app reads the `code`, not just the status.
- Blocked users get `403 user_blocked` on every call (workflow.md section 2); the blocked screen wins over onboarding.
- The profile query is a protected data hook built on `useAuthedQuery`, so it never fires while the session is restoring or signed out (BUG-0025).
- The MVP has the roles client and worker and no mode switch: the role is chosen once here and decides which home the app shows; it can't be changed later (E03 decision Q1/Q2).
- Choosing a role here does not save anything; the profile is created only when the client (US-0022) or worker (US-0023) step is submitted.

## UI notes
- Onboarding screen, step 1: title "Welcome to Handyman", question "How will you use Handyman?", two large choice cards: "I need something fixed" (sub-text "Post a repair and get offers from local workers") and "I fix things" (sub-text "Get repair jobs in the neighborhoods you cover"), and under them the note "You can't change this later." (plain info text, not an error). Each card is a button with an `accessibilityLabel`, at least 44×44.
- Tapping a card moves to the client step (US-0022) or the worker step (US-0023). Until those stories are built the cards may lead to a placeholder; that is acceptable only inside this story's branch.
- "Sign out" (secondary, with the existing "Sign out?" confirm dialog) is always visible on onboarding.
- Loading state while `GET /api/me` runs: the existing "Loading" screen; no flash of the home or error screen before onboarding.
- No stack header with raw route names (BUG-0023).
- All strings in `src/i18n/en.ts` under a new `onboarding` group; `src/ui` components and `theme.ts` tokens only.

## Out of scope
- Saving the profile (US-0022, US-0023).
- A mode switch between client and worker (not in the MVP).
- `404 profile_missing` on endpoints other than `GET /me` (comes with `POST /jobs` in E04 and every later user-scoped endpoint).
- Remembering the chosen role across a reload before the profile is saved (a reload starts onboarding again from step 1).

## Test notes
- Seeded users: Ana Marković +381600000201 (has a profile, AC4); Petar Stojanović +381600000204, not blocked in the seed: tests set and clear `blocked_at` themselves or mock a 403.
- Users with no profile: the local test numbers +381600000301, +381600000302 and +381600000303 (see Prerequisites). They are not seeded; once a test creates a profile for one, delete its `app.users` row (and related rows) to reuse it. Do not delete seeded users' rows.
- Update the existing tests that pin today's behavior: `HomeApi.test.tsx` "404 profile_missing shows the generic error for now" and the e2e edge test "404 profile_missing (out of scope, E03) currently shows the generic error" in `e2e/us-0010-app-calls-api-as-signed-in-user.spec.ts`.
- Edge cases: `404` with no body or a different `code` (generic error, AC5); profile created on another device while onboarding is open, then reload (goes home); `GET /api/me` called once per load, no loop (BUG-0031); phone width and desktop width; keyboard-only on web (Tab reaches both cards and Sign out).

## Prerequisites and test data
- platform-dev, during delivery of this story: add three local test numbers without a profile, +381600000301, +381600000302 and +381600000303, to the Supabase test OTP list (same fixed local code as the seeded users), keep them out of the seeder, and allow them in the dev config so the test that matches the OTP list against the seeded users still passes. They are used by every E03 onboarding test (US-0021 to US-0024).

## Open questions
- none

## Decisions
- 2026-12-04 (Q1): no mode switch; the role is chosen once in onboarding and the app shows the client or worker home by role.
- 2026-12-04 (Q2): the role can't be changed later; step 1 shows "You can't change this later." (AC1).
- 2026-12-04 (Q8): +381600000301 to +381600000303 are local test numbers without a profile (Prerequisites and test data).

## Dependencies
- Depends on US-0010 (home calls `GET /api/me`, blocked and generic error screens) and US-0002 (`404 profile_missing`).

## API contract
<Filled by backend-dev in contract mode.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): `Ac1_ac2_me_for_a_caller_without_profile_is_404_profile_missing_problem_json`, `Ac1_repeated_me_calls_stay_404_and_create_no_profile`; live 301/302/303 -> 404 profile_missing | | pass (app): `AC1 a number without a profile sees onboarding, never the generic error`, `AC1 slow GET /api/me shows Loading...`, `AC1 each card leads to its step and saves nothing...`, `AC1 onboarding fits ... at phone/desktop width`, `AC1 keyboard: Tab reaches both cards and Sign out...`; one-call-per-load not met, see BUG-0042 (medium) |
| AC2 | pass (api): `Ac1_ac2_me_for_a_caller_without_profile_is_404_profile_missing_problem_json` (only the 404 code the app redirects on) | | pass (app): `AC2 typed URL and reload ...`, `AC2 a fresh browser with a stored no-profile session ...`, `AC2 Back button never returns to the covered home screen`, `AC2 while onboarding is covered ...`; unknown path shows framework page, see BUG-0044 (low) |
| AC3 | pass (api): `Ac3_nothing_is_saved_for_a_caller_who_only_loaded_me_and_left`; live: 0 app.users rows for 301-303 after repeated GET /me | | pass (app): `AC3 Cancel keeps onboarding; confirming Sign out ... saves nothing`, `AC3 Sign out works from the client step too ...` |
| AC4 | pass (api): `Ac4_caller_with_a_profile_gets_200`, `Ac4_profile_created_while_onboarding_is_open_makes_me_return_200_afterwards`; live Ana 200 | | pass (app): `AC4 Ana (has a profile) goes home ...`, `AC4 profile created elsewhere ... reload goes home`, `AC4 cached profile_missing does not trap a user ...` |
| AC5 | pass (api): `Ac5_blocked_user_gets_403_user_blocked_not_profile_missing_and_can_be_unblocked`, `Ac5_missing_token_is_401_not_profile_missing`; live Petar 403 user_blocked, then 200 after clearing | | pass (app, blocked mocked): `AC5 404 with another code, 404 without a body and 5xx ...`, `AC5 a no-profile number with a failing API ...`, `AC5 403 user_blocked ...`; US-0010 e2e AC5 tests regress and some flake, see BUG-0042, BUG-0043 |

## Dev notes
