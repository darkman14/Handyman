---
id: US-0058
title: Client posts a repair request
epic: E04
feature: F04.1
status: done
---

## Story
As a client with a broken dishwasher, I want to describe the problem and tell where I live in one short form, with my neighborhood already filled in, so that workers nearby who fix appliances can offer to come.

## Acceptance criteria
- **AC1** Given I am Petar (client, home neighborhood Neimar, no jobs), when I tap "Post request", then the form opens with the neighborhood already set to "Neimar, Vračar". When I pick trade Plumbing, write a title and a description, type street "Maksima Gorkog" and house number "17" and tap "Post request", then `POST /api/jobs` creates an Open job in Neimar with the next job number. I land on My requests with the message "Request posted", and the new request "#n" is at the top with status "Open" and "No bids yet".
- **AC2** Given I also fill entrance "B", floor "4", apartment "15" and note "Intercom broken, call on arrival", when I post, then all of them are saved exactly as typed (trimmed) and come back in `GET /api/jobs/mine`. Optional fields I leave empty come back empty (null), not as spaces.
- **AC3** Given I am a new client without a home neighborhood (a profile just created on +381600000301), when I open the form, then the neighborhood is empty. When my first post succeeds with Đeram, then Đeram becomes my home neighborhood, and the next form opens with "Đeram, Zvezdara". When I then post in Fontana, my home stays Đeram. When Petar posts in Čubura, his home stays Neimar. A post that fails (`400`, `409 rating_pending`) never sets the home neighborhood.
- **AC4** Given I leave the neighborhood, the street or the house number empty (or only spaces), when I tap "Post request", then the app shows "Pick your neighborhood" / "Enter the street" / "Enter the house number" on those fields and nothing is sent. And when such a body is sent straight to `POST /api/jobs`, the API answers `400 validation_failed` naming each missing field, and no job is created.
- **AC5** Given a body sent straight to `POST /api/jobs` with an area id that is a municipality, a city or unknown, an unknown or missing trade, or a title, description or address field outside its limits, when it is sent, then the API answers `400 validation_failed` naming each wrong field, and no job is created. The app shows "Pick a trade", "Enter a title (3 to 100 characters)", "Describe the problem (at least 10 characters)" for its own checks and keeps every value I typed.
- **AC6** Given I tap "Post request" twice quickly, then exactly one request is sent and one job is created. Given the call fails with a server or network error, then I see "Something went wrong. Try again." near the button, everything I entered stays in the form, and posting again works.

## Business rules
- The client picks a trade, writes a title and description, and enters neighborhood, street, house number, and optionally entrance, floor, apartment and a note (workflow.md section 2, step 2).
- A job points at a neighborhood, never a municipality or city (workflow.md section 1, Location; section 3 `jobs.area_id`).
- Home neighborhood (decision Q2, interpretation 2026-12-12; see the epic README). The form pre-fills the neighborhood from `users.home_area_id` when it is set. The first successful `POST /jobs` sets `users.home_area_id` to the job's neighborhood when it is still empty, and never overwrites it after that. The client can pick another neighborhood for any request. Onboarding and the profile screens don't change.
- New jobs start Open (workflow.md section 2, Job lifecycle). The job number is a database-generated, increasing integer; gaps are fine; shown "#n" (E01 decision 2026-11-10).
- The client id comes from the token, never from the body; a body that sets `clientId`, `status`, `number` or `storeId` can't change them.
- Validation lives in the API (`400 validation_failed`, per field); the app's checks are only for quick feedback (US-0017, CLAUDE.md hard rules).
- Field limits (decision Q1), all trimmed:
  - title 3 to 100 characters;
  - description 10 to 2000;
  - street 2 to 100;
  - house number 1 to 10;
  - entrance, floor and apartment optional, at most 10 each;
  - note optional, at most 500.
- Who may post (profile, role, blocked) is US-0059; the rating gate is US-0060; store code US-0061; photos US-0063.

## UI notes
- The form is a route opened from "Post request" on the client home (US-0057). Title "New request".
- Fields, in order:
  - "What needs fixing?": the trade, single choice, same trades and order as `GET /api/trades`. Reuse the trade picker from US-0023 in single-choice mode.
  - "Title", placeholder "e.g. Dishwasher does not drain".
  - "Describe the problem", multi-line.
  - Section "Address":
    - "Neighborhood": reuse the area picker from US-0024 in single-choice mode (city → municipality → neighborhood, no "All of <municipality>"). The choice shows as "Čubura, Vračar" and is pre-filled from the home neighborhood. "Change" opens the picker.
    - "Street", "House number".
    - "Entrance (optional)", "Floor (optional)", "Apartment (optional)".
    - "Note for the worker (optional)", with helper text "Only the worker you hire sees your house number, entrance, floor, apartment and note."
- The app needs the client's home neighborhood (id, name, municipality) from the API. Backend-dev decides where in the contract step, for example in `GET /api/me`. No visible change to the profile screen.
- Primary button "Post request" with a loading state; "Cancel" goes back to home (no confirmation in E04).
- Field errors are announced and tied to their fields (as BUG-0022). Enter submits single-line fields on web (as BUG-0020). The first field with an error gets focus.
- Server error: "Something went wrong. Try again." near the button. Success: back to home / My requests with a "Request posted" banner; My requests and the home neighborhood are reloaded.
- Strings in `src/i18n/en.ts` (`requests` group); `react-hook-form` + `zod`; `src/ui` components and `theme.ts` tokens only; mutation hook in `src/features/requests`.

## Out of scope
- Photos (US-0063). The form gets the photo section there.
- Pre-filling street, house number or other address fields; asking for or editing the home neighborhood in onboarding or on the profile.
- Editing or deleting a posted request; cancel (E07).
- Notifying matched workers (E08).
- Store code (US-0061), rating gate (US-0060), role and profile checks (US-0059).

## Test notes
- Seeded users: every seeded client has a home neighborhood. Ana Marković +381600000201 is in Čubura, Milan Kostić +381600000202 in Bežanijska kosa, Ivana Nikolić +381600000203 in Đeram, Petar Stojanović +381600000204 in Neimar and Mila Pavlović +381600000205 in Krunski venac. Use them for pre-fill (AC1) and "a later post doesn't overwrite" (AC3, Petar posting in Čubura).
- "First post sets the home neighborhood" (AC3) needs a client with no home neighborhood. No seeded client has one, so use a no-profile number +381600000301 to 303 after creating a client profile through onboarding (US-0022), or a client the API test creates. Once that client has posted, the number has a home neighborhood until the database is reset.
- Never use Ivana for happy-path posting (she owes a rating, US-0060); she is the case for "a `409 rating_pending` doesn't set the home neighborhood". To test that, give a fresh client a Done job without their rating.
- Edge cases:
  - Fields:
    - whitespace-only street or house number gets `400`;
    - house numbers "17a", "17/3" and "bb" are accepted as text;
    - Serbian letters in street and note ("Njegoševa", "Đure Đakovića") round-trip;
    - each field at its limit and one over, after trimming;
    - a NUL or zero-width character in title or street gives `400`, never `500` (as BUG-0046/0047).
  - Ids and body:
    - area id 0, negative, a municipality (Vračar) or a city (Beograd) gets `400`;
    - trade id 0 or 999 gets `400`;
    - the extra body fields `clientId`, `status`, `number`, `storeId` and `homeAreaId` are ignored.
  - Home neighborhood:
    - two first posts in parallel by a client without a home neighborhood: the home neighborhood ends up as one of the two;
    - the pre-filled neighborhood can be cleared and replaced.
  - Numbering and repeats:
    - the job number increases by one between two posts (gaps allowed after failed inserts);
    - posting in two tabs at once creates two jobs (allowed; the app prevents only double taps).

## Open questions
- none

## Decisions
- 2026-12-12 (Q1): field limits as listed under Business rules.
- 2026-12-12 (Q2): the client's home neighborhood is used. The form pre-fills it, and the first successful post sets it when it is empty. This is a PO interpretation of the user's answer "use neighborhood", recorded in the epic README for confirmation.

## Dependencies
- Depends on US-0057 (client home with "Post request" and My requests). Reuses the trade picker (US-0023) and area picker (US-0024); `GET /api/trades` (US-0019) and `GET /api/areas` (US-0020).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | pass (live; Post_creates_an_open_job...). Low: BUG-0060 createdAt precision differs from reads | pass: "AC1 Petar: neighborhood pre-filled with Neimar, Vračar; post lands on My requests..." |
| AC2 | pass (Optional_address_fields_left_empty_or_blank_come_back_as_null, Multi_line_fields_keep_line_breaks...) | pass: "AC2 optional fields are saved trimmed; left empty (or spaces) they are stored as null" |
| AC3 | pass (live 301 Deram then Fontana kept; Six_parallel_first_posts..., A_client_who_owes_a_rating_and_has_no_home_neighborhood...) | pass: "AC3 a new client has no neighborhood; the first post sets the home neighborhood...", "Petar posting in Čubura keeps his home Neimar", "a 409 rating_pending never sets the home neighborhood" |
| AC4 | pass (Missing_or_blank_neighborhood_street_and_house_number_are_400...). Low: BUG-0059 wrong message for invisible char | pass: "AC4 empty neighborhood, street and house number..." |
| AC5 | pass (BUG-0058 fixed, verified live 2026-12-19; invisible letters in title, street, house number, note give 400 with one message) (Wrong_json_shapes_are_400..., Single_line_fields_refuse_invisible_and_control_characters) | pass: "AC5 trade, title and description messages; every typed value stays", "AC5 per-field 400 answers from the API..." |
| AC6 | pass for API (two parallel posts create two jobs; app prevents double tap) | pass: "AC6 two quick taps send exactly one request", "a 5xx shows the error near the button...", "a network failure..."; keyboard, Tab order, 390 px with 44 px targets, dark mode and large font also pass |

## Dev notes
