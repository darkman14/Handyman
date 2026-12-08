---
id: BUG-0054
title: A client opening /profile-work sees "Something went wrong. Try again." with no way to retry
story: US-0027
criterion: AC5
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Sign in as a client (Ana) and open `/profile-work` directly (typed address).

## Expected
The client never reaches the screen: they are sent back to the profile, or see a clear message that it is not available.

## Actual
The screen says "Something went wrong. Try again." with only a Cancel button; there is nothing to retry, which suggests a failure that did not happen.

## Evidence
- Failing test (expected failure): `us-0027-worker-changes-trades-and-coverage.spec.ts` > `AC5 a client never sees "Change trades and coverage"; opening /profile-work directly ...`
- Verified 2026-12-08: the test now expects a redirect to `/profile` and passes.

## Suggested fix (optional)
In `EditWorkScreen`, when the profile has loaded but the role is not worker, `router.replace(PROFILE)`.
