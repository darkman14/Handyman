---
id: BUG-0030
title: US-0009 open-redirect e2e tests fail with "Too many attempts. Try again in a minute." when the whole suite runs (real OTP rate limit)
story: US-0009
criterion: AC2
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Fresh static web build on 8081, API on 5080, local Supabase.
2. `cd frontend && npm run e2e -- us-0007 us-0008 us-0009 us-0010 --workers=1`.

## Expected
All `AC2 open redirect attempt is ignored: ...` tests pass.

## Actual
4 of 8 fail (which ones varies: `//evil.com`, `javascript:alert(1)`, `\evil.com`, `/code` in one run; others in another). Each test requests a real OTP for +381600000201 through the UI; the sign-in screen shows "Too many attempts. Try again in a minute." and the Code field never appears. Run alone, they pass. This is the test environment's per-number OTP rate limit, not an app defect (the app's error message is correct), but the suite is order- and load-dependent, which the testing rules treat as a bug.

## Evidence
`frontend/e2e/artifacts/us-0009-stay-signed-in-and-*-attempt-is-ignored-*/error-context.md`

## Suggested fix (optional)
In those tests, skip the real "Send code" and open `/code?phone=...&redirect=...` flow or sign in via a helper that avoids a real OTP send, or mock the OTP request as US-0008 tests do (`mock(page, OTP, 200, {})`); keep one real send. Alternatively raise the local Supabase OTP rate limit in the dev config.

## Verified fixed
The `AC2 open redirect attempt is ignored` tests in us-0009 now mock the OTP send (as US-0008 does); the fixed code 123456 is still verified by the real Supabase. Full run `us-0009 us-0008 us-0007` with one worker: 102 passed.
