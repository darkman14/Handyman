---
id: US-0010
title: App calls the API as the signed-in user
epic: E02
feature: F02.3
status: done
---

## Story
As a signed-in client or worker, I want the app to talk to the Handyman API as me, so that everything I see and do afterwards is mine, and I get a clear message if my access was removed.

## Acceptance criteria
- **AC1** Given I am signed in, when the home screen loads, then the app calls `GET /api/me` with my access token and shows a "Signed in" confirmation; while loading it shows a loading state.
- **AC2** Given my access token expired while the app was open, when the app next calls the API, then it uses a refreshed token and the call succeeds without me signing in again.
- **AC3** Given the API answers `401` even after a token refresh, when that happens, then I am signed out and see the sign-in screen with "Your session has ended. Sign in again."
- **AC4** Given my account is blocked (API answers `403` with code `user_blocked`), when the app calls the API, then I see a full-screen message "Your account has been blocked. Contact support." with a "Sign out" button and no contact details, and no other screen is reachable.
- **AC5** Given the API can't be reached (network error or `5xx`), when the home screen loads, then I see "Something went wrong. Try again." with a "Try again" button that repeats the call.

## Business rules
- The app sends the Supabase access token to the API (workflow.md section 1, Auth).
- Blocked users get `403` with code `user_blocked` on every API call (workflow.md section 2, Business rules; section 4). Only that code shows the blocked screen.
- Server state only through TanStack Query hooks and the typed client generated from the OpenAPI contract (CLAUDE.md hard rules).

## UI notes
- Home placeholder: loading, success ("Signed in"), error with "Try again".
- Blocked screen: full screen, plain generic copy with no phone, email or link, single "Sign out" action.
- Session-ended message appears on the sign-in screen as an info banner.
- `src/ui` components only; strings in `src/i18n/en.ts`.

## Out of scope
- Profile content and the `profile_missing` onboarding redirect (E03).
- Offline caching.
- Support contact details on the blocked screen (generic text only for the MVP).

## Test notes
- Seeded users: Ana Marković +381600000201 (normal client); block Petar Stojanović +381600000204 by setting `blocked_at` in the local database for AC4, and clear it afterwards.
- Jest tests with a mocked API client and mocked Supabase: success, refresh then success, `401` after refresh, `403` blocked, network error.
- Web e2e (Playwright, qa-app): sign in as Ana with `123456` and see "Signed in".
- Edge cases: several API calls failing with `401` at once must sign out only once; `403` with a different code (e.g. `not_allowed`) must not show the blocked screen; API base URL on a phone on the LAN (not `localhost`).

## Open questions
- none

## Dependencies
- Depends on US-0002 (`GET /api/me` resolving the caller, `403 user_blocked`), US-0003 (Petar seeded in `app.users` for the AC4 check) and US-0008/US-0009 (signed-in session and refresh).

## Decisions
- 2026-11-10: the blocked-user code is `user_blocked` (decided in US-0002; now in AC4).
- 2026-11-10: the blocked screen shows generic text without support contact details for the MVP.

## API contract
`GET /api/me` (no behaviour change, contract made truthful):
- 200 `MeResponse { id: uuid }`
- 401 problem+json, code `unauthorized` (missing/invalid token)
- 403 problem+json, code `user_blocked`
- 404 problem+json, code `profile_missing`
- `ProblemDetails` schema now has a `code: string` property (all problem+json bodies carry a stable code; validation errors also carry `errors`).

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (api): `Ac1_me_with_valid_token_returns_200_with_exactly_the_id` | pass (app): `AC1 home shows a loading state, then Signed in, and the call carries a bearer token`, `AC1 token never appears in the URL or the browser console`, `AC1 reload keeps calling the API as the same user` |
| AC2 | n/a | pass (app, real API + Supabase): `AC2 invalid access token that is not yet expired is replaced by a refreshed one and the call succeeds`, `AC2 expired access token is refreshed silently before the call` |
| AC3 | pass (api, status): `Ac3_me_without_token_returns_401`, `Ac3_me_with_garbage_token_returns_401`, `Ac3_me_with_expired_token_returns_401`. Gap: 401 body is empty, not problem+json with a code, BUG-0027 (low), pinned by `KNOWN_GAP_BUG_0027_...` | pass (app): `AC3 401 after a successful refresh signs out once...`, `AC3 banner is gone after the next sign-in...`, `AC3 401 when the refresh is rejected...`, `AC3 banner is not a permanent flag...`. Several parallel 401s cannot be triggered from the home screen (one call); covered by Jest only |
| AC4 | pass (api): `Ac4_blocked_user_gets_403_problem_json_user_blocked_on_me_and_other_endpoints`, `Ac4_unblocked_again_after_clearing_blocked_at`, `Ac4_blocked_body_has_no_contact_details_or_user_data`, `Ac4_a_different_403_code_does_not_collide_with_user_blocked`, `Ac4_missing_profile_is_404_profile_missing_never_user_blocked`. Contract tests: `Contract_*` (4) | pass (app): `AC4 blocked user sees the full-screen message...`, `AC4 blocked screen stays through URL navigation, reload and the back button`, `AC4 blocked user does not make the app loop...` (BUG-0031), `AC4 blocked: Tab and Shift+Tab cannot leave the blocked screen...` (BUG-0028), `AC4 Sign out from the blocked screen...`, `AC4 403 with another code (not_allowed) or no body...`, phone and desktop width tests. Confirmed manually in a real browser with real Petar blocked (cleared afterwards): message plus single Sign out, focus on the message, Tab cannot leave, URLs and back keep it, 1 call to /api/me, Sign out returns to sign-in, Ana signs in afterwards. BUG-0028, 0029, 0031 fixed |
| AC5 | n/a | pass (app): `AC5 500/502/503 shows the error message and Try again repeats the call`, `AC5 network error ...`, `AC5 double click on Try again ...`, `AC5 error screen ... phone width` |

## Dev notes
