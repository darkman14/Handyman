---
id: US-0024
title: Worker picks the neighborhoods they cover
epic: E03
feature: F03.2
status: done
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
| AC1 | n/a for api (picker UI; data from GET /api/areas, US-0020) | pass: us-0024 `AC1 the coverage step lists the municipalities...`, `AC1 more than one city...` |
| AC2 | n/a for api (picker UI behaviour) | pass with defect: `AC2 tick a municipality...`, `AC2 ticking neighborhoods one by one...`, `AC2 ticking a collapsed municipality...`; fail: tri-state not exposed as aria-checked (BUG-0050, medium), Space does not toggle (BUG-0051) |
| AC3 | pass: US_0022_to_0027_ProfileTests.Areas_are_returned_with_municipality_sorted_by_parent_name_then_name, Duplicate_ids_are_stored_once; live: Nikola/Marko/Stefan GET /me list neighborhoods only, ordered by parentName then name, Serbian letters (Čubura, Đeram) correct | pass: us-0024 `AC3 whole Vračar plus Đeram saves exactly those seven neighborhoods...` (real create on +381600000303) |
| AC4 | pass: US_0022_to_0027_ProfileTests.Municipality_city_and_unknown_area_ids_are_400_areaIds, Worker_create_needs_at_least_one_trade_and_one_area_and_saves_nothing; US_0022_to_0027_QaAdversarialTests.Failed_saves_of_every_kind_leave_name_bio_sets_and_approval_untouched (mixed valid + municipality rejected whole) | pass: us-0024 `AC4 no neighborhood picked...`, `AC4 a server 400 naming areaIds...` |
| AC5 | n/a for api (loading and error states are app-only) | pass: us-0024 `AC5 areas slow`, `AC5 areas failing...`, `AC5 opening a municipality is slow...`, `AC5 the call for a municipality fails...`, `AC5 ticking a collapsed municipality while its call fails...` |

## Dev notes
