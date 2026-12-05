---
id: US-0024
title: Worker picks the neighborhoods they cover
epic: E03
feature: F03.2
status: ready
---

## Story
As a busy electrician, I want to tick the neighborhoods I am willing to drive to, a whole municipality at a time if I like, so that I only get jobs close enough to be worth the trip.

## Acceptance criteria
- **AC1** Given I am on the worker onboarding coverage step ("Where do you work?"), when it opens, then I see the municipalities of the city from `GET /api/areas` (Novi Beograd, Vračar, Zvezdara for the placeholder data), and opening a municipality shows its neighborhoods in Serbian Latin order (Vračar: Crveni krst, Čubura, Englezovac, Kalenić, Krunski venac, Neimar).
- **AC2** Given a municipality, when I tick the municipality itself, then all its neighborhoods become ticked; unticking one neighborhood leaves the municipality shown as partly selected; ticking all its neighborhoods one by one shows the municipality as fully selected; unticking the municipality clears all its neighborhoods.
- **AC3** Given I picked whole Vračar plus Đeram in Zvezdara, when I tap "Create profile", then `PUT /api/me` saves exactly those seven neighborhoods as my coverage, and `GET /api/me` returns them as neighborhoods (id and name), never as a municipality or city.
- **AC4** Given I picked no neighborhood, when I tap "Create profile", then the app shows "Pick at least one neighborhood" and nothing is saved; and when a worker body with no areas, an unknown area id, or the id of a municipality or city is sent straight to `PUT /api/me`, the API answers `400` `validation_failed` naming the areas field, and nothing is saved.
- **AC5** Given the areas call fails or is slow, when the coverage step loads or a municipality is opened, then I see a loading state, and on failure "Something went wrong. Try again." with "Try again", and the trades, name and bio I already entered are kept.

## Business rules
- Jobs and worker coverage are matched at neighborhood level; coverage is stored only as neighborhoods (workflow.md section 1, Location; section 3 `worker_areas`; section 7 slice 3 test "coverage stored at neighborhood level").
- Picking a municipality selects all its neighborhoods (workflow.md section 7, slice 3). It is a picker shortcut only: a neighborhood added to that municipality later is not covered automatically (consistent with US-0005 AC4).
- Areas load level by level from `GET /api/areas?parentId=` (workflow.md section 4; US-0020).
- A worker needs at least one trade and at least one covered neighborhood; the API enforces both (from this story on, a worker without coverage can't be created).

## UI notes
- Area picker: a reusable `src/features` component (also used in US-0027). Levels: city → municipality → neighborhoods. When there is only one city, the picker opens it directly and shows its municipalities; with more cities it starts at the city list.
- Each municipality row: expand/collapse, a tri-state checkbox ("All of Vračar" as its `accessibilityLabel`; states none / partly / all) and a count "3 of 6". Neighborhood rows are checkboxes. Targets 44×44, state not shown by colour alone, keyboard operable on web.
- A summary under the title, e.g. "7 neighborhoods selected".
- Error "Pick at least one neighborhood" announced and tied to the picker.
- "Create profile" moves from the trades step to this step (last worker step).
- Strings in `src/i18n/en.ts`; `src/ui` components and `theme.ts` tokens only. Areas are public reference data loaded with a TanStack Query hook in `src/features`.

## Out of scope
- Search by name, a map, or a radius around an address (PostGIS radius search is out of the MVP).
- More than one city in the placeholder data (the picker must still work if there are more).
- Changing coverage later (US-0027).
- A worker home neighborhood.

## Test notes
- Seeded users: a test number with no profile, +381600000301 to +381600000303 (US-0021, Prerequisites and test data). Compare with seeded coverage: Jelena covers all of Vračar and Zvezdara (US-0005).
- Edge cases: tick Vračar, untick Čubura, re-tick it (fully selected again); tick all three municipalities (16 neighborhoods); collapse a municipality and check its selection is kept; the same neighborhood id twice in the body (stored once); city id, municipality id, `0`, negative and unknown ids in the body (`400`); a mix of valid neighborhoods and one municipality (whole body rejected, nothing saved); Serbian sort (Č after C, Đ after D); phone width with long names; screen reader announces the tri-state.

## Open questions
- none. It stays `draft` until US-0023, which it builds on, is `ready`.

## Dependencies
- Depends on US-0023 (worker onboarding steps and `PUT /api/me` for workers). Uses `GET /api/areas` (US-0020).

## API contract
<Filled by backend-dev in contract mode.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | | |
| AC2 | | |
| AC3 | | |
| AC4 | | |
| AC5 | | |

## Dev notes
