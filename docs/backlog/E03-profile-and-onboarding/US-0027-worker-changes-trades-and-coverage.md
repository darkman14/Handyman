---
id: US-0027
title: Worker changes trades and coverage
epic: E03
feature: F03.2
status: done
---

## Story
As a worker whose situation changed (I started doing plumbing, or I no longer drive to Zvezdara), I want to update my trades and the neighborhoods I cover, so that I get the jobs I now want and stop getting the ones I don't.

## Acceptance criteria
- **AC1** Given I am a worker (Nikola: Appliance repair and Plumbing, Vračar and Novi Beograd), when I open "Change trades and coverage" from my profile, then the trade picker and area picker open with my current trades and neighborhoods already ticked (Vračar and Novi Beograd shown as fully selected).
- **AC2** Given I add Electrical, remove Plumbing, untick Novi Beograd and tick Đeram, when I tap "Save changes", then `PUT /api/me` replaces my trades with exactly Appliance repair and Electrical and my coverage with exactly Vračar's six neighborhoods plus Đeram, and my profile shows the new lists.
- **AC3** Given I untick every trade or every neighborhood, when I save, then the app shows "Pick at least one trade" or "Pick at least one neighborhood" and nothing changes; the same body sent straight to `PUT /api/me` answers `400` `validation_failed` naming the field, and my stored trades and coverage are unchanged (no half-saved state).
- **AC4** Given I am an approved worker (Nikola), when `PUT /api/me` saves trades or coverage that differ from my stored ones, then my approval is cleared (`approved_at` empty) and `GET /api/me` returns me as not approved, in the same all-or-nothing save; my name and bio are unchanged. Given the trades and coverage sent are the same as stored (in any order, duplicates ignored), then I stay approved. Given I am pending (Stefan), then I stay pending whatever I change.
- **AC5** Given I am a client (Ana), when I send trades or areas to `PUT /api/me`, then the answer is `400` `validation_failed` naming the field and nothing changes; and the app never shows "Change trades and coverage" to a client.
- **AC6** Given I am an approved worker and changed my trades or neighborhoods, when I tap "Save changes", then before anything is sent I see a confirm dialog "Send your profile for approval again?" with "Changing your trades or neighborhoods means an admin must approve your profile again. Until then you won't see new jobs." and the buttons "Save and send" and "Cancel"; "Cancel" keeps my picks and saves nothing; "Save and send" saves, and afterwards my profile shows "Waiting for approval" and the home shows "Your profile is waiting for approval. You'll see jobs once an admin approves it." A pending worker, or an approved worker with no real change, saves without the dialog.

## Business rules
- Workers set trades and areas through `PUT /me` (workflow.md section 4); coverage is stored at neighborhood level only (workflow.md section 1, Location).
- A worker needs at least one trade and one covered neighborhood (US-0023, US-0024).
- Picking a municipality selects all its neighborhoods; a neighborhood added to it later is not covered automatically (F03.2).
- Trades, coverage and approval rules are enforced by the API; the save is all or nothing (US-0015).
- Re-approval: when an approved worker changes their trades or covered neighborhoods, the API clears `worker_profiles.approved_at` (workflow.md section 3); the worker is pending and must be approved again by an admin (E10). A change means the stored set of trades or of neighborhoods differs after the save; order and duplicates don't count. The app's warning is only a courtesy; the API resets approval whatever the app sends.
- A pending worker sees no open jobs (workflow.md section 2); that is tested in E05 with `GET /jobs/open`.
- Changes only affect what the worker is matched with from now on; bids already sent stay as they are (bids come in E05).

## UI notes
- Profile screen (workers only): "Change trades and coverage". The screen reuses the trade picker (US-0023) and area picker (US-0024) with current values preselected, then "Save changes" (disabled while nothing changed, loading state) and "Cancel".
- Approved workers only, when trades or neighborhoods differ from the stored ones: an info line on the screen before saving, "Changes to trades or neighborhoods need a new approval.", and the confirm dialog of AC6 ("Send your profile for approval again?", "Save and send", "Cancel"), using the existing confirm dialog component.
- Success: back on the profile with "Changes saved"; after a re-approval save the status reads "Waiting for approval" and the home shows the pending banner (US-0025).
- Errors: field errors as in onboarding; save failure "Something went wrong. Try again." keeps the picks.
- Leaving with unsaved changes discards them (no confirm dialog in the MVP).
- Strings in `src/i18n/en.ts`; `src/ui` components and `theme.ts` tokens only; the profile query (`useAuthedQuery`) is refreshed after saving.

## Out of scope
- Approving the worker again (E10 admin); notifying the admin of a change or the worker of the new approval (E08/E10).
- Testing that a re-pending worker sees no open jobs (E05).
- Effects on open jobs, bids or notifications (E05, E08).
- Editing name and bio (US-0026).

## Test notes
- Seeded users: Nikola Đorđević +381600000103 (approved worker), Stefan Ilić +381600000104 (pending), Ana Marković +381600000201 (client, AC5). Restore Nikola's trades, coverage and `approved_at` after the test: the seeder never changes existing worker data (US-0005 AC4), so a restart will not reset it, and a re-pending Nikola breaks later tests that expect him approved (E05 bids).
- Edge cases: save with no change (approved stays approved, no dialog); same lists in a different order or with duplicates (still approved); remove a neighborhood only (narrowing still resets approval); untick and re-tick the same trade before saving (no change, no dialog); "Cancel" in the dialog then leave the screen (nothing saved, still approved); a body that changes coverage and also sets `approvedAt` (ignored, pending); a `400` save leaves approval unchanged; replace all trades with a different set; tick all 16 neighborhoods then save; a body with a municipality id mixed in (`400`, nothing changes); duplicate ids; two devices saving different coverage at once (last save wins, never a mix of both); a worker whose stored coverage includes a neighborhood the picker shows partly (preselection correct).

## Open questions
- none

## Decisions
- 2026-12-04 (Q5): re-approval is kept. An approved worker who changes trades or covered neighborhoods goes back to pending (`approved_at` cleared) and must be approved again by an admin; the app warns before saving and shows the pending state afterwards (AC4, AC6). This story has six criteria by the owner's choice, to keep the API rule and its warning together.

## Dependencies
- Depends on US-0023 (trade picker), US-0024 (area picker) and US-0025 (profile screen).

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
| AC1 | n/a for api (preselection is app-only; GET /me returns the stored sets) | pass: us-0027 `AC1 Nikola opens the screen with Appliance repair and Plumbing ticked...`, `AC1 direct URL and reload on /profile-work keep the preselection...` |
| AC2 | pass: US_0022_to_0027_ProfileTests.Pending_worker_stays_pending_and_sets_are_replaced_completely; live Nikola/302 replace sets exactly | pass (mock and real): BUG-0048 fixed (the save now sends the stored name). us-0027 `AC2 + AC6 Nikola: add Electrical...` (mock) and `AC4 + AC6 real: an approved worker changes trades and coverage...` (real API, 3 full runs) pass |
| AC3 | pass: US_0022_to_0027_ProfileTests.Worker_update_with_empty_or_invalid_sets_is_400, Failed_save_changes_nothing_not_even_the_name_or_the_other_set; US_0022_to_0027_QaAdversarialTests.Failed_saves_of_every_kind_leave_name_bio_sets_and_approval_untouched (name, bio, sets, approval unchanged) | pass: us-0027 `AC3 every trade unticked...`, `AC3 a server 400 naming tradeIds or areaIds...` |
| AC4 | pass: US_0022_to_0027_ProfileTests.Reapproval_matrix_for_an_approved_worker (12 cases); US_0022_to_0027_QaAdversarialTests.Narrowing_coverage_to_a_subset_resets_approval_and_widening_from_a_subset_also_resets, Re_approval_reset_is_idempotent_and_a_second_identical_save_does_not_matter, Body_that_sets_approved_cannot_approve_a_pending_worker_or_keep_a_changed_one_approved, Two_devices_saving_different_coverage_at_once_end_with_exactly_one_of_them; live Nikola (reorder/dups/name/bio keep approval, one area removed resets) and Stefan (stays pending) | pass (app side: unchanged selection keeps Save disabled, no info line): us-0027 `AC4 + AC6 untick and re-tick the same trade...`, `AC6 a pending worker (Stefan) saves without the dialog...`; real end-to-end: `AC4 + AC6 real: ...` and `AC4 real: a pending worker who saves the unchanged selection...` pass (BUG-0048 fixed) |
| AC5 | pass: US_0022_to_0027_ProfileTests.Client_sending_bio_trades_or_areas_is_400_naming_each_field; US_0022_to_0027_QaAdversarialTests.Client_sending_empty_bio_or_empty_arrays_is_still_400 | pass with defect: us-0027 `AC5 a client never sees Change trades and coverage...` (button hidden; low BUG-0054: /profile-work typed by a client shows a generic error), `AC5 a failed save (5xx, network)...` |
| AC6 | n/a for api (confirm dialog is app-only; api resets approval whatever the app sends, see AC4) | pass with defect: us-0027 `AC2 + AC6 Nikola...` (dialog text, buttons, nothing sent before confirm), `AC4 + AC6 Cancel in the dialog keeps the picks...`, `AC6 double tap...`, `AC6 an approved worker who only narrows coverage...`; low: Escape does not close the dialog (BUG-0055) |

## Dev notes
