---
id: BUG-0032
title: HomeApi AC1 test is flaky: the loading state can be gone before the test looks for it
story: US-0010
criterion: AC1
severity: low
status: fixed
found-by: user (CI)
---

## Steps to reproduce
1. Run `npm test` on a fast machine or in CI.
2. `home calls GET /api/me > AC1 shows loading, then Signed in, sending the access token` fails with `Unable to find an element with accessibility label: Loading`, while the rendered tree already shows "Signed in".

## Expected
The test passes on every run.

## Actual
The mocked fetch resolves immediately, so the loading state is already replaced by "Signed in" when the test asserts it.

## Resolution
The test now holds the response back with a deferred promise, asserts the loading state and that "Signed in" is not yet shown, then releases the response. The tests in `HomeApi.test.tsx` and `HomeScreen.test.tsx` also create their `QueryClient` with `gcTime: 0`: the default 5-minute garbage-collection timers kept Jest workers from exiting ("A worker process has failed to exit gracefully") and made single-file runs hang. Six repeated runs and a cold-cache full run pass (125 of 125).
