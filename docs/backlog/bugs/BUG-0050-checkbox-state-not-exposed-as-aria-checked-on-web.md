---
id: BUG-0050
title: Checkbox state (checked, partly, expanded) is not exposed to assistive technology on web
story: US-0024
criterion: AC2
severity: medium
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Open the trade picker (onboarding, or Profile > Change trades and coverage) in a browser.
2. Inspect a trade checkbox, tick it, and inspect again. Same for a municipality checkbox with some neighborhoods ticked ("All of Vračar").

## Expected
The element has `role=checkbox` and `aria-checked="true|false|mixed"`, so a screen reader announces checked, not checked and partly checked (US-0024 test notes: "screen reader announces the tri-state"). The show and hide buttons expose `aria-expanded`.

## Actual
The DOM is `<div role="checkbox" aria-label="Electrical" tabindex="0">` before and after ticking: no `aria-checked` (and no `aria-expanded` on the expander). The state exists only as a drawn tick or dash, so a screen reader user cannot tell what is selected. `Checkbox` passes `accessibilityState={{ checked }}`, which react-native-web does not turn into aria attributes.

## Evidence
- Failing tests (expected failures): `us-0023-...spec.ts` > `AC2 the ticked state of a trade is exposed to assistive technology`; `us-0024-...spec.ts` > `AC2 the tri-state is exposed to assistive technology`

## Suggested fix (optional)
In `src/ui/Checkbox.tsx` add `aria-checked={checked}` (`'mixed'` is valid), and `aria-expanded` in `Button` when `expanded` is set (as `aria-busy` was added for BUG-0021).

## Resolution
`Checkbox` sets `aria-checked` (true, false, mixed) and `Button` sets `aria-expanded` when `expanded` is given. The expected-failure markers in the US-0023 and US-0024 specs are removed.
