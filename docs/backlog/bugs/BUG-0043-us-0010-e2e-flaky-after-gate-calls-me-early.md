---
id: BUG-0043
title: US-0010 e2e tests flake after US-0021 (blocked tests stay on "/", expired-token and OTP tests fail intermittently)
story: US-0021
criterion: AC5
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Export the web app from this branch, then run `E2E_SKIP_BUILD=1 npx playwright test e2e/us-0010 e2e/us-0007 --retries=0` several times.
2. Across 4 runs, besides the deterministic BUG-0042 failures: once the four "AC4 blocked ..." tests failed waiting for `/home` (URL stayed `/`), once "AC2 expired access token is refreshed silently before the call", once "US-0007 AC2 real local Supabase accepts a seeded number".

## Expected
Stable results run after run.

## Actual
Intermittent failures. Probable cause (not proven): `GET /api/me` now fires on the sign-in screen before the redirect to `/home`, so a mocked `403 user_blocked` shows the blocked screen while the URL is still `/`, and the early call races the token refresh. The US-0007 failure may be the local OTP rate limit when several specs request codes for the same number.

## Evidence
- Failing tests: see steps; the US-0021 spec itself passed 36/36 with `--repeat-each=2`.

## Suggested fix (optional)
Same as BUG-0042 (no profile query on public paths). Re-run the whole e2e suite 3 times afterwards; if blocked tests still wait for `/home`, wait for the blocked message instead of the URL.

## Resolution
The first fix (BUG-0042, no profile query on public paths) was not the whole cause. Two separate causes, both proven by repeating the tests with `--retries=0`:

1. Blocked tests (US-0010 AC4, 5 tests plus the 2 viewport tests): with a 403 `user_blocked` the gate unmounts the navigator and shows only the blocked screen, so the URL is not stable (it could stay `/` while the blocked message was already visible). A test-only assumption: `signIn(page)` waited for `/home`. Fixed in the spec: those tests use `signIn(page, false)` and wait for the blocked message. Pinned by a Jest test in `AuthGate.test.tsx` (blocked answer shows the message, no navigation, no children).
2. Expired-token test (US-0010 AC2) and a real app bug: `GET /api/me` was called twice right after sign-in (about 300 ms apart). AuthGate and HomeScreen observe the same query; the second observer mounted after the first answer, the data was stale (staleTime 0) and it refetched. Fixed in `useMe` with `staleTime: 30_000` (Try again still refetches explicitly). Pinned by a Jest test (a late second observer does not call again; red without the fix, 2 calls).

Proof: `--repeat-each=30 --retries=0` on US-0010 AC4 plus AC2 expired token, 270 of 270 passed; whole e2e set with `--retries=0`, 147 of 147 passed. Typecheck, 151 Jest tests and the web build are green.
