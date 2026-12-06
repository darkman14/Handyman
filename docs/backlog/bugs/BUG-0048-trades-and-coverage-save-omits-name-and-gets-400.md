---
id: BUG-0048
title: The trades and coverage save sends no name and the API answers 400 name, so it always fails
story: US-0027
criterion: AC2
severity: high
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Create a worker (for example +381600000302 through onboarding), then open Profile > Change trades and coverage.
2. Tick one more trade and tap Save changes (confirm with Save and send for an approved worker).
   Same with the API: `PUT /api/me` with `{"tradeIds":[...],"areaIds":[...]}` and no `name` on a worker that has a profile.

## Expected
The save succeeds: the sent trades and neighborhoods replace the stored ones, name and bio stay (US-0027 AC2, AC4; contract: omitted fields stay unchanged), and after a re-approval save the profile shows Waiting for approval.

## Actual
The app sends `{ tradeIds, areaIds }` only (`EditWorkScreen.send`). The API answers `400 validation_failed` naming `name` ("Name must have 2 to 60 characters, including a letter.") because it validates the name even when it is omitted on an update. The app maps no `name` error on this screen, so the user sees "Something went wrong. Try again." and a retry never works. Nothing is saved, so US-0027 AC2, AC4 and AC6 cannot be completed by a real user. Unit tests and mocked e2e tests do not catch it; only a real save does.

## Evidence
- Failing test (expected failure, flips when fixed): `us-0027-worker-changes-trades-and-coverage.spec.ts` > `AC4 + AC6 real: an approved worker changes trades and coverage...`
- Live API check: a body without `name` gives `400 {"errors":{"name":[...]}}`; `{"name":"Test Radnik 2"}` alone gives 200; `{}` gives 400 name.

## Suggested fix (optional)
Either side can fix it. The contract text (omitted trades and areas stay unchanged) suggests the API should treat an omitted `name` the same way on an update (`SaveMe`: validate the name only when sent or when creating). Or the app sends the current name (and bio) with the lists in `EditWorkScreen.send`. Decide which, then keep the real (non-mocked) test.

## Resolution
Fixed in the app, backend unchanged. The API validates `name` on every PUT (role stays optional on update), so `EditWorkScreen` now sends the stored name together with `tradeIds` and `areaIds`; bio and role are omitted (unchanged). The Jest fake of PUT /api/me in `Profile.test.tsx` now answers 400 `name` when no valid name is sent, like the real API, and the test asserts the name is sent. The real e2e test is a normal test now.
