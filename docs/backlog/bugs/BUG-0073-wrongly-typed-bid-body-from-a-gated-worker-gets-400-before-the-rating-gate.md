---
id: BUG-0073
title: A wrongly typed bid body from a worker who owes a rating gets 400 instead of 409 rating_pending
story: US-0074
criterion: AC2
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Have a worker who owes a rating (Jelena +381600000102, an unrated Done job) and an open job that matches her.
2. `POST /api/jobs/{id}/bids` with `{ "arrivalWindowStart": "<future>", "arrivalWindowEnd": "<future + 2 h>", "diagnosticFee": "x", "hourlyRate": 200 }`. Also try `"hourlyRate": 1.5` and `"arrivalWindowStart": "tomorrow"`.
3. Compare with a body that is only missing fields (`{ "note": "x" }`): that one correctly answers `409 rating_pending`.

## Expected
`409 rating_pending`: the gate is checked before the body (US-0074 AC2, decision Q5: caller checks, then `409 rating_pending`, then `400`).

## Actual
`400 validation_failed` ("The request could not be read..."). A value of the wrong JSON type (string for a number, a fraction for a whole number, an unparseable date) is rejected by model binding before the handler runs, so the gate never gets a chance. Missing fields are fine because they bind as null.

## Notes
- Test: `frontend/e2e/us-0074-worker-who-owes-a-rating-cant-bid.spec.ts`, "AC2 a wrongly typed body from a gated worker is still 409 rating_pending, not 400 (BUG-0073)" (red until fixed). The missing-fields case in the same file passes.
- Low impact: the app validates before sending, so a normal client never sends such a body. Same root cause as BUG-0072 (strict typed binding of the request body); fixing both together (bind loosely, validate in the handler after the gate) would cover both.
- The same order issue can apply to a pending worker (`worker_not_approved` before `400`, US-0071 AC5) and to US-0060 on `POST /api/jobs`; worth a check by qa-api.

## Fix evidence
Fixed by the same change: the gates (worker_not_approved, rating_pending) now run before the body is read, on both POST /api/jobs/{id}/bids and POST /api/jobs. Test: `Wrongly_typed_body_from_a_pending_worker_is_403_and_from_a_worker_owing_a_rating_is_409` plus the E04 case. OpenAPI contract unchanged.
