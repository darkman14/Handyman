---
id: BUG-0055
title: Escape does not close the confirm dialog on web
story: US-0027
criterion: AC6
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Sign in as an approved worker (Nikola), Profile > Change trades and coverage, change a trade, tap Save changes.
2. With the dialog open, press Escape. The Sign out dialog behaves the same.

## Expected
Escape closes the dialog like Cancel (dialog pattern; keyboard-only users).

## Actual
The dialog stays open; only the Cancel button closes it. `ConfirmDialog` passes `onRequestClose` to `Modal`, which react-native-web does not call for Escape.

## Evidence
- Failing test (expected failure): `us-0027-worker-changes-trades-and-coverage.spec.ts` > `AC6 the dialog closes with Escape`
- Verified 2026-12-08: Escape closes the confirm dialog and the Sign out dialog (`us-0027` AC6 tests pass).

## Suggested fix (optional)
In `src/ui/ConfirmDialog.tsx` add a web key handler for Escape (a `ConfirmDialog.web.tsx`, or a `keydown` listener while visible).
