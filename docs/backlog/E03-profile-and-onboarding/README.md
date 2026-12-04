---
id: E03
title: Profiles, onboarding and worker coverage
slice: 3
status: draft
---

## Goal
Someone who signs in for the first time is no longer stuck on "Something went wrong": they land on a short onboarding, say whether they need something fixed (client) or fix things (worker), give their name and, as a worker, the trades they do and the neighborhoods they cover. From then on the app knows who they are: clients are greeted by name and are ready to post a request in E04, and workers have exactly the trades and coverage that matching in E05 needs, stored at neighborhood level. A new worker can see that their profile is waiting for approval, and every user can see and edit their own profile.

Reference data endpoints (`GET /api/trades`, `GET /api/areas`) already exist (E01, US-0019 and US-0020); this epic builds the profile API (`GET /me` full profile, `PUT /me`) and the screens that use them: onboarding, profile, trade picker and area picker.

## Success measure
- A brand-new phone number signs in on web, iOS and Android and reaches a saved client or worker profile in under 2 minutes, with no error screen on the way.
- Every seeded user sees their own profile with the data from workflow.md section 7 ("Seeded development data"): name, phone, role and, for workers, trades, covered neighborhoods and approval state (Stefan pending, the others approved).
- API tests prove that coverage is stored only as neighborhoods (never a municipality or city), that a worker can't be saved without at least one trade and one neighborhood, and that every rule is enforced by the API whatever the app sends.
- In the pilot, no worker profile is missing trades or coverage, and the share of first sign-ins that end with a saved profile is tracked (target: 80 %).

## Features
- F03.1 Onboarding after first sign-in
- F03.2 Worker trades and coverage
- F03.3 My profile

## Rules for this epic
- **Roles, no mode switch.** The MVP uses the roles client and worker. The role is chosen once in onboarding and the app shows the client or the worker home by role; there is no client/worker mode switch. Onboarding warns "You can't change this later." (US-0021).
- **Role is fixed.** Once a profile exists, `PUT /api/me` with a different role answers `400 validation_failed` naming `role` (US-0026). Admin is never self-assigned.
- **Name and bio.** Name is required, trimmed, 2 to 60 characters. Worker bio is optional, at most 500 characters (US-0022, US-0023, US-0026).
- **Re-approval.** When an approved worker changes their trades or covered neighborhoods, `worker_profiles.approved_at` is cleared: the worker is pending again and must be approved again by an admin (E10). The app warns before saving and shows the pending state afterwards (US-0027, US-0025). Changing only name or bio never touches approval.
- **Coverage** is stored at neighborhood level only; picking a municipality is a picker shortcut (US-0024).

## Out of scope
- `GET /api/trades` and `GET /api/areas` themselves (built in E01).
- Client home neighborhood (`home_area_id`): not in E03; asked in E04.
- A client/worker mode switch (not in the MVP).
- Showing jobs, bids or open jobs (E04, E05). **Carry to E05:** the slice 3 test "a worker without approval can't list jobs" is built and tested in E05, with `GET /jobs/open` (also for a worker sent back to pending by a trades/coverage change). E03 only shows the approval state (US-0025).
- `404 profile_missing` on endpoints other than `GET /me`. **Carry to E04 and later:** it is an acceptance criterion of `POST /jobs` (E04) and of every later user-scoped endpoint. Public reference endpoints stay `200`.
- Approving workers (E10 admin), notifying a worker when they are approved or sent back to pending, notifying the admin of a change (E08/E10).
- Rating averages on the profile (E07).
- Changing the phone number, deleting the account, profile photos, Serbian translations.
- Admin screens in the app: the admin uses Razor Pages (E10); in the app the admin only sees the generic home.

## Open questions (epic level)
- none

## Decisions
- 2026-12-04 (Q1): no mode switch; roles client and worker are used in the MVP, chosen once at onboarding; the app shows the client or worker home by role.
- 2026-12-04 (Q2): role can't change once a profile exists (`400 validation_failed` naming `role`); onboarding warns "You can't change this later."
- 2026-12-04 (Q3): name required, trimmed, 2 to 60 characters; worker bio optional, max 500.
- 2026-12-04 (Q4): no client home neighborhood in E03; it is asked in E04.
- 2026-12-04 (Q5): re-approval is kept: an approved worker who changes trades or covered neighborhoods goes back to pending (`approved_at` cleared) until an admin approves again.
- 2026-12-04 (Q6): the "unapproved worker can't list jobs" test moves to E05.
- 2026-12-04 (Q7): `profile_missing` on other endpoints is an AC of `POST /jobs` (E04) and every later user-scoped endpoint. The human updates workflow.md.
- 2026-12-04 (Q8): three local test numbers without a profile, +381600000301 to +381600000303, are added to the Supabase test OTP list and allowed in the dev config; platform-dev does it while delivering US-0021.
