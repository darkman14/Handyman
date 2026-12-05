---
id: US-0026
title: Edit my name and bio
epic: E03
feature: F03.3
status: ready
---

## Story
As a client or worker, I want to correct my name and, as a worker, update the short text about my work, so that the people I deal with see accurate details.

## Acceptance criteria
- **AC1** Given I am signed in with a profile, when I open "Edit profile", change my name and tap "Save changes", then `PUT /api/me` updates it, I see "Changes saved", and the profile and home screen show the new name without a reload.
- **AC2** Given I am a worker, when I change my bio and save, then the new bio shows on my profile, and my trades, coverage and approval state are unchanged (Marko stays approved, Stefan stays pending).
- **AC3** Given a name that is empty or shorter than 2 or longer than 60 characters after trimming, or (worker) a bio over 500 characters, when I save, then the app shows the field error ("Enter your name" or "Keep it under 500 characters") and nothing changes; the same body sent straight to `PUT /api/me` answers `400` `validation_failed` naming the field, and the stored profile is unchanged.
- **AC4** Given I have a profile, when a `PUT /api/me` asks for a different role (client to worker, worker to client, or admin), then the answer is `400` `validation_failed` naming `role` and nothing changes.
- **AC5** Given I leave "Edit profile" with unsaved changes ("Cancel" or back), when I return to the profile, then the old values are shown and nothing was saved; given saving fails with `5xx` or a network error, then I see "Something went wrong. Try again." and my edits are kept in the form.

## Business rules
- `PUT /me` creates or updates the profile (workflow.md section 4); the phone is not editable (it comes from sign-in).
- One role per user (E01 decision 2026-11-10); the role is fixed once a profile exists (no mode switch); admin is never self-assigned.
- Name required, trimmed, 2 to 60 characters; worker bio optional, at most 500 characters; same as at creation (US-0022, US-0023) and enforced by the API.
- Updating name or bio never changes approval, trades or coverage (only a trades/coverage change sends an approved worker back to pending, US-0027).
- Blocked users get `403 user_blocked` (workflow.md section 2).

## UI notes
- "Edit profile" from the profile screen. Form: "Your name", and for workers "About your work (optional)" with a character counter. Buttons "Save changes" (loading state, disabled while nothing changed) and "Cancel".
- Success: back on the profile screen with a "Changes saved" confirmation (announced to screen readers).
- Phone and role are shown read-only on the profile, not in the form.
- Saving is a TanStack Query mutation in `src/features`; afterwards the profile query (`useAuthedQuery`) is refreshed so home and profile agree.
- Strings in `src/i18n/en.ts`; `src/ui` components and `theme.ts` tokens only. Enter submits on web.

## Out of scope
- Trades and coverage (US-0027).
- Changing the phone number, role, or deleting the account.
- Admin editing other users (E10).

## Test notes
- Seeded users: Ana Marković +381600000201 (client), Marko Jovanović +381600000101 (approved worker), Stefan Ilić +381600000104 (pending worker), Petar Stojanović +381600000204 blocked for the `403` check. Restore names after the test (the seeder does not overwrite them).
- Edge cases: saving the same values (allowed, no change); name with surrounding spaces (trimmed); a client body that adds a bio, trades or areas (`400` naming the field, as in US-0022 AC4); a worker body that leaves out trades or areas entirely (proposal: fields left out are not changed; confirm in contract); two devices saving at once (last save wins, no error); a body that sets `approvedAt` (ignored); Marko saves a new bio and his unchanged trades and areas come along in the body (still approved: only a real change of trades or coverage resets approval, US-0027).

## Open questions
- none

## Decisions
- 2026-12-04 (Q2): the role can't change once a profile exists (AC4).
- 2026-12-04 (Q3): name 2 to 60 characters after trimming, bio optional up to 500 (AC3).

## Dependencies
- Depends on US-0025 (profile screen) and US-0022/US-0023 (`PUT /api/me` create path).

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
| AC1 | | |
| AC2 | | |
| AC3 | | |
| AC4 | | |
| AC5 | | |

## Dev notes
