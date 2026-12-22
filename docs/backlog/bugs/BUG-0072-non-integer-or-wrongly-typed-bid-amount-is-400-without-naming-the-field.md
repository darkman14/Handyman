---
id: BUG-0072
title: A non-integer or wrongly typed bid amount is refused with 400 but the answer does not name the field
story: US-0073
criterion: AC1
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Sign in as an approved matching worker (Marko +381600000101) and take any job id.
2. `POST /api/jobs/{id}/bids` with a valid window and `"hourlyRate": 1.5` (also `"diagnosticFee": 1500.5` or `"diagnosticFee": "abc"`).
3. Compare with `"hourlyRate": 0` (a range error).

## Expected
`400 validation_failed` with `errors` naming each wrong field (US-0073 AC1: "a non-integer amount ... `400 validation_failed` naming each wrong field"), the same shape as the range errors: `"errors": { "hourlyRate": ["Enter an amount from 1 to 100,000."] }`.

## Actual
`400 validation_failed` with the generic detail "The request could not be read. Check the body and parameters." and no `errors` object. The body is rejected while it is deserialised, before the bid rules run, so the field is not named. The web app cannot map this answer to a field (its own check blocks it first, so a user does not see it, but a server answer for another client or a changed form would show only "Something went wrong. Try again.").

## Notes
- Test: `frontend/e2e/us-0073-bid-rules-enforced-by-api.spec.ts`, "AC1 a non-integer or wrongly typed amount is 400 validation_failed naming the field (BUG-0072)" (red until fixed).
- Suggested fix: bind the amounts as `decimal?`/`JsonElement`/`double?` (or a converter that records the property name) and let the existing validator report `diagnosticFee` / `hourlyRate`; or map the `JsonException` path (`$.hourlyRate`) to `errors`.
- The status code is right (400, never 500); this is the field naming only.

## Fix evidence
Fixed with `LenientBody<T>` (Infrastructure/LenientBody.cs): `POST /api/jobs/{id}/bids` and `POST /api/jobs` bind the body unread; the handler reads it after the caller checks and gates, and every wrongly typed field is reported as 400 validation_failed with an `errors` entry naming it (hourlyRate 1.5, diagnosticFee 1500.5 or "abc", arrivalWindowStart "tomorrow"). OpenAPI contract unchanged. Tests: `Wrongly_typed_field_is_400_validation_failed_naming_each_wrong_field` and `Wrongly_typed_field_is_400_naming_it_but_a_client_owing_a_rating_still_gets_409` (backend, all green).
