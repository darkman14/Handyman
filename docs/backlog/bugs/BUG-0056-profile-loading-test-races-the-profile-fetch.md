---
id: BUG-0056
title: Profile.test "AC1 shows a loading state" fails on a fast CI run because the profile has already loaded
story: US-0025
criterion: AC1
severity: medium
status: fixed
found-by: user (CI run on feat/e03-profile-stories)
---

## Steps to reproduce
1. Run `npm test -- --silent` in CI (faster than the dev machine). `Profile.test.tsx` "AC1 shows a loading state, then a client name, formatted phone and Client" fails with "Unable to find an element with text: Loading your profile". The rendered tree already shows Ana Marković. It passed 212 of 212 locally.

## Expected
The test checks the loading state deterministically.

## Actual
`await renderScreen(...)` yields a microtask turn, so the mocked session and `/api/me` can resolve before the assertion. Pass or fail depends on timing.

## Notes
Test bug, not a screen bug: ProfileScreen shows the loading screen while `me.isPending`. Fix: do not await the render, so the assertion runs right after the first render.
