---
id: BUG-0104
title: Space does not pick the focused star in the rating form on web (Enter does)
story: US-0088
criterion: AC1
severity: medium
status: closed
found-by: qa-app
---

## Steps to reproduce
1. Web, sign in as Ana (+381600000201) with a Done job she has not rated, open `/requests/<id>`.
2. Tab to the first star ("1 star"), or focus any star.
3. Press Space.

## Expected
The focused star is picked ("Rating N of 5"). The stars are `role=radio`; Space is the standard key for a radio, and the story UI notes require the picker to work with the keyboard on web (Enter and Space).

## Actual
Nothing happens on Space. Arrow keys, Home, End and Enter all work (`Stars.tsx` handles them in `onKeyDown` on the group); Space is not handled, and react-native-web's Pressable does not turn Space into a press for `role=radio`. A keyboard user who follows the usual radio habit cannot pick with Space.

## Evidence
- `frontend/e2e/us-0088-rate-each-other.spec.ts` "AC1 Space picks the focused star (radio) - BUG-0104" fails; the Enter test passes.
- Screenshot: `frontend/e2e/artifacts/us-0088-rate-each-other-US-9b3e4-cused-star-radio---BUG-0104-chromium/test-failed-1.png` (removed when the suite is re-run).

## Suggested fix (optional)
In `Stars` `onKeyDown` also treat `' '` (and `Spacebar`) as "pick the star that has focus" (use `e.target`/the radio's index), with `preventDefault` so the page does not scroll.

## Resolution

Fixed in `Stars.tsx`: Space now picks the focused star (with preventDefault so the page does not scroll). Unit test added in `ui.test.tsx`. Re-verified by the e2e test "AC1 Space picks the focused star (radio) - BUG-0104" (green).
