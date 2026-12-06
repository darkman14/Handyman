---
id: US-0023
title: New worker creates a profile with their trades
epic: E03
feature: F03.1
status: done
---

## Story
As an electrician who just signed in for the first time, I want to say who I am and which kinds of repair I do, so that Handyman only sends me jobs I can actually take once I am approved.

## Acceptance criteria
- **AC1** Given I have no profile and chose "I fix things", when I enter my name, pick at least one trade from the trade picker, optionally write a short bio and tap "Create profile", then `PUT /api/me` creates a worker profile with my name, phone, bio and exactly the trades I picked, and the profile is not approved.
- **AC2** Given the trade picker, when it opens, then it shows the six trades from `GET /api/trades` in their fixed order (Appliance repair, Electrical, Plumbing, Heating & AC, Painting, Carpentry), each as a checkbox I can tick and untick; while they load I see a loading state, and if the call fails I see "Something went wrong. Try again." with "Try again".
- **AC3** Given I picked no trade, when I tap "Create profile", then the app shows "Pick at least one trade" and nothing is saved; and when a worker body with no trades, an unknown trade id, or a bio over 500 characters is sent straight to `PUT /api/me`, the API answers `400` `validation_failed` naming the field, and no profile is created.
- **AC4** Given my worker profile was just created, when I land on the home screen, then it greets me by name and shows "Your profile is waiting for approval. You'll see jobs once an admin approves it."
- **AC5** Given I saved my worker profile, when `GET /api/me` is called, then it returns role `worker`, my name, bio, my trades (id and name, in the fixed trade order) and that I am not approved; and the same trade sent twice in the body is stored once.

## Business rules
- `PUT /me` creates or updates the profile; workers also set trades and areas (workflow.md section 4).
- Every new worker starts without approval (`worker_profiles.approved_at` empty); a worker sees open jobs only after admin approval (workflow.md section 2). Nothing in the `PUT /me` body can set approval.
- Name as in US-0022 (required, trimmed, 2 to 60 characters); bio optional, at most 500 characters.
- Trades come from `GET /api/trades` in their fixed order (US-0019); the API accepts only known trade ids.
- Same role, name, phone and blocked rules as US-0022 (one role per user, admin never self-assigned, phone from sign-in, `403 user_blocked`).

## UI notes
- Onboarding worker steps: "About you" (name, as in US-0022, plus "About your work (optional)" multi-line bio with a character counter), then "What do you fix?" (trade picker). Coverage becomes the next step in US-0024; "Create profile" sits on the last step.
- Trade picker: a reusable `src/features` component (also used in US-0027 and, single-select, in E04), checkboxes with `accessibilityLabel` = trade name, 44×44 targets, selected state visible without colour alone.
- Errors: "Pick at least one trade" (announced, tied to the list); server error "Something went wrong. Try again." keeps everything typed and picked.
- "Back" between steps keeps entered values.
- Home pending message is an info banner, not an error.
- Strings in `src/i18n/en.ts`. Trades are public reference data, so their TanStack Query hook in `src/features` does not need `useAuthedQuery`; the profile query and the save mutation are protected and follow the `useAuthedQuery` rule.

## Out of scope
- Covered neighborhoods (US-0024). Until US-0024 ships, a worker may be saved without coverage; that is fine because a pending worker sees no jobs.
- Approving the worker (E10) and telling them about it (E08/E10).
- Trade icons or descriptions; certificates, documents or photos of work.

## Test notes
- Seeded users: a test number with no profile, +381600000301 to +381600000303 (US-0021, Prerequisites and test data). After this test that number stays a worker until its `app.users` row is deleted.
- Edge cases: tick and untick all six trades; trade id `0`, negative, non-numeric and an id that doesn't exist; duplicate trade ids; bio of exactly 500 and 501 characters, bio with line breaks and Serbian letters; trades endpoint slow or failing while the name is already typed; the body tries to set `approved`/`approvedAt` (ignored, still pending); double tap on "Create profile" gives one profile and one set of trades.

## Open questions
- none

## Decisions
- 2026-12-04 (Q3): name required, trimmed, 2 to 60 characters; bio optional, max 500 characters (AC3).
- 2026-12-04 (Q2): the role can't change once saved (US-0026 AC4).

## Dependencies
- Depends on US-0021 (onboarding and role choice) and US-0022 (the client profile path and `PUT /api/me` basics, built first). Uses `GET /api/trades` (US-0019).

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
| AC1 | pass: US_0022_to_0027_ProfileTests.Worker_is_created_pending_with_trades_in_trades_endpoint_order_and_trimmed_bio, Worker_body_cannot_set_approved; US_0022_to_0027_QaAdversarialTests.Body_that_sets_approved_cannot_approve_a_pending_worker_or_keep_a_changed_one_approved | pass: us-0023 `AC1 name, bio and trades: the worker flow ends in a not approved worker profile...`, `AC1 a worker with an empty bio sends no bio key`, `AC1 double click on Create profile...` |
| AC2 | n/a for api (picker is app-only; trade order and data come from GET /api/trades, US-0019) | pass with defects: `AC2 the trade picker lists the six trades in the fixed order...`, `AC2 while trades load...`, `AC2 a failing trades call...`; fail: ticked state not exposed as aria-checked (BUG-0050, medium), Space does not toggle (BUG-0051, medium; Enter works) |
| AC3 | pass with defect: US_0022_to_0027_ProfileTests.Worker_create_needs_at_least_one_trade_and_one_area_and_saves_nothing, Unknown_trade_ids_are_400_tradeIds, Bio_limit_is_500_characters; US_0022_to_0027_QaAdversarialTests.Wrong_json_types_and_malformed_bodies_are_400_validation_failed_and_create_nothing, Bio_of_500_emoji_passes_and_501_fails_and_padding_does_not_count, More_than_500_distinct_ids_is_400_and_many_duplicates_collapse; FAIL: bio with NUL char gives 500 (BUG-0046) US_0022_to_0027_QaAdversarialTests.Bio_with_a_nul_character_is_a_400_not_a_500_and_creates_nothing. Wrong JSON type answers 400 validation_failed but without an errors map naming the field | pass: us-0023 `AC3 no trade picked...`, `AC3 the name step still checks the name...`, `AC3 a bio longer than 500 cannot be typed...`, `AC3 a server rejection of the trades or bio...` |
| AC4 | n/a for api (home banner is app-only; API gives approved=false: US_0022_to_0027_ProfileTests.Get_me_shows_approval_state_from_approved_at) | pass: us-0023 `AC4 right after creation the home greets by name and shows the pending message...` |
| AC5 | pass: US_0022_to_0027_ProfileTests.Worker_is_created_pending_with_trades_in_trades_endpoint_order_and_trimmed_bio, Duplicate_ids_are_stored_once, Worker_without_bio_gets_null_bio; US_0022_to_0027_QaAdversarialTests.Injection_looking_bio_is_stored_and_returned_verbatim_with_line_breaks, Get_me_exposes_only_the_documented_fields_for_each_role | pass: us-0023 `AC5 GET /api/me returns role worker, name, bio, trades in fixed order, not approved...` |

## Dev notes
