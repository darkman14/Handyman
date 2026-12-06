---
id: BUG-0046
title: A NUL character (\u0000) in name or bio makes PUT /api/me answer 500 server_error instead of 400
story: US-0022
criterion: AC3
severity: medium
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. Sign in as a user with no profile (+381600000301) and call `PUT /api/me` with `{"role":"client","name":"Ana\u0000Mar"}`.
2. Same with a worker body and `"bio":"x\u0000y"` (valid trades and areas).

## Expected
`400 validation_failed` naming `name` (or `bio`); nothing saved. The API rejects every invalid body with a field error (US-0022 AC3, US-0023 AC3, US-0026 AC3).

## Actual
`500` `{"code":"server_error","detail":"Something went wrong. Try again."}`. Postgres refuses `0x00` in text; the error surfaces at `SaveChangesAsync`. Nothing is stored (the transaction fails), so there is no data damage, but any client (or a curious user) can trigger server errors and error logs at will, and the app would show a generic error with a retry that never succeeds.

## Evidence
- Failing tests: `US_0022_to_0027_QaAdversarialTests.Name_with_a_nul_character_is_a_400_not_a_500`, `...Bio_with_a_nul_character_is_a_400_not_a_500_and_creates_nothing`.
- Live API (http://127.0.0.1:5080): `PUT /api/me` with the bodies above gives `[500]`.

## Suggested fix (optional)
In `Features/Me/SaveMe.cs` (`ValidName`, bio check): reject strings containing `\0` (ideally any control character except `\n`/`\t` in bio) with the field error.

## Resolution
`SaveMe` now refuses control characters: in name any control character (NUL, line break, tab) and in bio any except newline, carriage return and tab, with 400 validation_failed naming the field. Tests: `US_0022_to_0027_QaAdversarialTests`.
