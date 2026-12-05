---
id: BUG-0042
title: GET /api/me is called twice right after sign-in; four US-0010 e2e tests (5xx and network error) now fail
story: US-0021
criterion: AC1
severity: medium
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Count `GET /api/me` requests (Playwright `page.on('request')`).
2. Sign in with +381600000301 (no profile) on web: first call is made while the URL is still `/code`, a second one 8 ms later at `/home`, both answered `404 profile_missing`. Then onboarding shows.
3. Same with Ana and a mocked `500` for `/api/me`: two calls instead of one.
4. `cd frontend && E2E_SKIP_BUILD=1 npx playwright test e2e/us-0010 --retries=0` (after `npx expo export --platform web`).

## Expected
One `GET /api/me` per load (story US-0021 test notes: "called once per load, no loop"); the US-0010 AC5 tests, which pin one call per attempt, stay green.

## Actual
Two calls on sign-in. Bounded and stable (no loop, BUG-0031 is not back). The `useMe()` hook in `AuthGate` runs on the public sign-in screen as soon as the session exists, and `HomeScreen` mounts a second observer of the same errored query, which refetches on mount (`retryOnMount`). Failing now: us-0010 "AC5 500/502/503 shows the error message and Try again repeats the call" and "AC5 network error ..." (expected 1 call, got 2).

## Evidence
- Failing tests: `us-0010-app-calls-api-as-signed-in-user.spec.ts` AC5 500, 502, 503, network error (deterministic, every run).
- US-0021 test "AC1 a number without a profile sees onboarding" asserts only the bound (<= 2) and a stable count.

## Suggested fix (optional)
Do not enable the profile query on public paths (only fire it once the gate is on a protected path), and/or set `retryOnMount: false` on `useMe`; then restore the exact count of 1 in the US-0021 e2e test.

## Resolution
`useMe({ enabled })` now takes an enabled flag and `AuthGate` passes `enabled: !isPublicPath(pathname)`, so the profile query never runs on `/` or `/code`. `useMe` also sets `retryOnMount: false`, so the second observer in `HomeScreen` does not refetch an errored query. Result: exactly one `GET /api/me` per load, including after an error; "Try again" still refetches explicitly. Jest: new AuthGate test (no call on public paths). The US-0021 e2e assertion is back to exactly 1 call. US-0007..US-0010 and US-0021 e2e, 3 runs with `--retries=0`: 146 of 147 passed each time; the only failure is US-0007 AC2 (real Supabase), which hits "Too many attempts. Try again in a minute." (local OTP rate limit, number +381600000201 is also used by other specs).
