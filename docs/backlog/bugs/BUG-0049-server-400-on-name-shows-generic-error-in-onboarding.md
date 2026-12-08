---
id: BUG-0049
title: A server 400 naming name shows the generic error instead of an error on the name field in onboarding
story: US-0022
criterion: AC3
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Sign in as a number without a profile (+381600000301), choose "I need something fixed".
2. Enter the name `12345` (or two emoji) and tap Create profile. The app accepts it (2 to 60 characters); the API rejects it (a letter is required).

## Expected
The 400 names `name`: the field shows "Enter your name" (as for local validation, AC3) and the form stays on the name step. For a worker, the flow goes back to the "About you" step.

## Actual
The screen shows "Something went wrong. Try again." near the button and nothing says the name is the problem; retrying with the same name fails forever. For a worker the message appears on the last step (coverage), far from the name field. The edit profile screen (US-0026) maps the same 400 correctly, so only onboarding is affected.

## Evidence
- Failing test (expected failure): `us-0022-new-client-creates-profile.spec.ts` > `AC3 a server 400 on name ... is shown on the name field`
- Also seen for a worker with name `😀😀` through the coverage step: generic error on the areas step.
- Verified 2026-12-08: the test is now a normal passing test (test.fail removed).

## Suggested fix (optional)
In `OnboardingScreen`, on a save error read the `errors` keys (`serverFieldErrors` exists in `profile/profileUtils.ts`): `name` -> `setError('name', ...)` and, for workers, `setStep('about')`; `bio` the same.
