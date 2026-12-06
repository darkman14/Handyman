---
id: BUG-0051
title: Space does not toggle a focused checkbox on web, only Enter does
story: US-0023
criterion: AC2
severity: medium
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Open the trade picker or the area picker in a browser.
2. Tab to a checkbox and press Space.

## Expected
The checkbox toggles (standard checkbox behaviour; US-0024 UI notes: "keyboard operable on web"; test notes: keyboard Tab/Space).

## Actual
Space does nothing; Enter toggles it. Keyboard and screen reader users who follow the standard checkbox pattern cannot select trades or neighborhoods.

## Evidence
- Failing test (expected failure): `us-0023-...spec.ts` > `UI keyboard: the Space key toggles a focused checkbox`. A passing test documents that Enter works.

## Suggested fix (optional)
In `src/ui/Checkbox.tsx` handle Space on web (a `Checkbox.web.tsx` with `onKeyDown`), or render a native `<input type=checkbox>` on web.

## Resolution
`Checkbox` handles the Space key (keydown) and toggles like a press; Enter keeps working through Pressable. The expected-failure marker in the US-0023 spec is removed.
