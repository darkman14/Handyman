---
id: US-0058
title: Client posts a repair request
epic: E04
feature: F04.1
status: draft
---

## Story
As a client with a broken dishwasher, I want to describe the problem and tell where I live in one short form, so that workers nearby who fix appliances can offer to come.

## Acceptance criteria
- **AC1** Given I am Petar (client, no jobs), when I tap "Post request", pick trade Plumbing, write a title and a description, pick Vračar > Neimar in the neighborhood picker, type street "Maksima Gorkog" and house number "17" and tap "Post request", then `POST /api/jobs` creates an Open job with the next job number. I land on My requests with the message "Request posted", and the new request "#n" is at the top with status "Open" and "No bids yet".
- **AC2** Given I also fill entrance "B", floor "4", apartment "15" and note "Intercom broken, call on arrival", when I post, then all of them are saved exactly as typed (trimmed) and come back in `GET /api/jobs/mine`. Optional fields I leave empty come back empty (null), not as spaces.
- **AC3** Given I leave the neighborhood, the street or the house number empty (or only spaces), when I tap "Post request", then the app shows "Pick your neighborhood" / "Enter the street" / "Enter the house number" on those fields and nothing is sent. And when such a body is sent straight to `POST /api/jobs`, the API answers `400 validation_failed` naming each missing field, and no job is created.
- **AC4** Given a body sent straight to `POST /api/jobs` with an area id that is a municipality, a city or unknown, an unknown or missing trade, or a missing, too short or too long title, description or any field over its limit, when it is sent, then the API answers `400 validation_failed` naming each wrong field, and no job is created. The app shows "Pick a trade", "Enter a title", "Describe the problem" for its own checks and keeps every value I typed.
- **AC5** Given I tap "Post request" twice quickly, then exactly one request is sent and one job is created. Given the call fails with a server or network error, then I see "Something went wrong. Try again." near the button, everything I entered stays in the form, and posting again works.

## Business rules
- The client picks a trade, writes a title and description, and enters neighborhood, street, house number, and optionally entrance, floor, apartment and a note (workflow.md section 2, step 2).
- A job points at a neighborhood, never a municipality or city (workflow.md section 1, Location; section 3 `jobs.area_id`).
- New jobs start Open (workflow.md section 2, Job lifecycle). The job number is a database-generated, increasing integer; gaps are fine; shown "#n" (E01 decision 2026-11-10).
- The client id comes from the token, never from the body; a body that sets `clientId`, `status`, `number` or `storeId` can't change them.
- Validation lives in the API (`400 validation_failed`, per-field); the app's checks are only for quick feedback (US-0017, CLAUDE.md hard rules).
- Field limits (proposed, Q1): title trimmed 3 to 100 characters; description trimmed 10 to 2000; street trimmed 2 to 100; house number trimmed 1 to 10; entrance, floor, apartment optional, at most 10 each; note optional, at most 500.
- Who may post (profile, role, blocked) is US-0059; the rating gate is US-0060; store code US-0061; photos US-0063.

## UI notes
- Route for the form, opened from "Post request" on the client home (US-0057). Title "New request".
- Fields in order: "What needs fixing?" (trade, single choice, same trades and order as `GET /api/trades`; reuse the trade picker from US-0023 in single-choice mode), "Title" (placeholder "e.g. Dishwasher does not drain"), "Describe the problem" (multi-line), then section "Address": "Neighborhood" (reuse the area picker from US-0024 in single-choice mode: city → municipality → neighborhood; no "All of <municipality>"; the chosen neighborhood is shown as "Čubura, Vračar"), "Street", "House number", "Entrance (optional)", "Floor (optional)", "Apartment (optional)", "Note for the worker (optional)" with helper text "Only the worker you hire sees your house number, entrance, floor, apartment and note."
- Primary button "Post request" with loading state; "Cancel" back to home (no confirmation needed in E04).
- Field errors announced and tied to their fields (as BUG-0022); Enter submits single-line fields on web (as BUG-0020); the first field with an error gets focus.
- Server error: "Something went wrong. Try again." near the button. Success: back to home / My requests with a "Request posted" banner, list query refreshed.
- Strings in `src/i18n/en.ts` (`requests` group); `react-hook-form` + `zod`; `src/ui` components and `theme.ts` tokens only; mutation hook in `src/features/requests`.

## Out of scope
- Photos (US-0063). The form gets the photo section there.
- Pre-filling the address from an earlier request or a home neighborhood (Q2).
- Editing or deleting a posted request; cancel (E07).
- Notifying matched workers (E08).
- Store code (US-0061), rating gate (US-0060), role/profile checks (US-0059).

## Test notes
- Seeded users: Petar Stojanović +381600000204 (client, no jobs) and Mila Pavlović +381600000205 for posting; Ana Marković +381600000201 posting a second request (her list then has two, newest first). Never use Ivana +381600000203 for happy-path posting (she owes a rating, US-0060).
- Edge cases: whitespace-only street or house number (400); house numbers "17a", "17/3", "bb" (accepted as text); Serbian letters in street and note ("Njegoševa", "Đure Đakovića") round-trip; each field at its limit and one over (after trimming); area id 0, negative, a municipality (Vračar), a city (Beograd) → 400; trade id 0 / 999 → 400; extra body fields `clientId`, `status`, `number`, `storeId` ignored; a NUL or zero-width character in title or street gives 400, never 500 (as BUG-0046/0047); the job number increases by one between two posts (gaps allowed after failed inserts); posting in two tabs at once creates two jobs (allowed, app prevents only double taps).

## Open questions
- Q1: Field limits. Recommendation: the limits under Business rules (title 3 to 100, description 10 to 2000, street 2 to 100, house number 1 to 10, entrance/floor/apartment at most 10, note at most 500), all inside the existing column sizes.
- Q2: Client home neighborhood (deferred from E03). Recommendation: don't ask for a home neighborhood and don't write `users.home_area_id` in the MVP. Instead, a later small story pre-fills the whole address from the client's latest request (most clients post from the same flat). Not part of this story.

## Dependencies
- Depends on US-0057 (client home with "Post request" and My requests). Reuses the trade picker (US-0023) and area picker (US-0024); `GET /api/trades` (US-0019) and `GET /api/areas` (US-0020).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | | |
| AC2 | | |
| AC3 | | |
| AC4 | | |
| AC5 | | |

## Dev notes
