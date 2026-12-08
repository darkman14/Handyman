---
id: BUG-0052
title: Enter in the name field does nothing on the worker edit profile form
story: US-0026
criterion: AC1
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Sign in as a worker (Marko), Profile > Edit profile.
2. Change the name and press Enter.

## Expected
UI notes: "Enter submits on web". The form saves, as it does for a client.

## Actual
Nothing happens for a worker (the name field has `returnKeyType=next` and no submit handler); the client form submits. Users must use the mouse or Tab to Save changes.

## Evidence
- Failing test (expected failure): `us-0026-edit-name-and-bio.spec.ts` > `UI a worker pressing Enter in the name field saves`
- Verified 2026-12-08: the test is now a normal passing test (test.fail removed).

## Suggested fix (optional)
In `EditProfileScreen` set `onSubmitEditing={() => void onSave()}` for workers too (Enter in the multi-line bio stays a line break).
