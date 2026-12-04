---
id: BUG-0028
title: Blocked screen only covers the home screen; its buttons stay focusable and readable behind it
story: US-0010
criterion: AC4
severity: medium
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Block Petar (`update app.users set blocked_at = now() where phone = '+381600000204'`), or mock `GET /api/me` to answer `403 {"code":"user_blocked"}`.
2. Sign in as Petar on `http://localhost:8081` (code 123456). The full-screen "Your account has been blocked. Contact support." appears.
3. Press Tab repeatedly, or list the page's buttons with a screen reader or `getByRole('button')`.

## Expected
Nothing but the blocked screen is reachable: one "Sign out" button, no other focusable element or readable content (AC4: "no other screen is reachable").

## Actual
`AuthGate` renders `BlockedScreen` as an absolutely positioned sibling over the still mounted navigator. Behind it the home screen is in the DOM and the accessibility tree: heading "Welcome", "Something went wrong. Try again.", a "Try again" button and a second "Sign out" button. Tab cycles Try again, Sign out, Sign out, then the browser chrome. Pressing Enter on the hidden "Try again" repeats the blocked call. Page text read by a screen reader contains both screens; there are 3 buttons named Try again/Sign out/Sign out instead of 1. Sighted mouse users see only the blocked card.
Same root cause as BUG-0025 (overlay is not modal, content behind is not hidden).

## Evidence
- Test now asserts the fixed behaviour (`AC4 blocked: Tab and Shift+Tab cannot leave the blocked screen, one button, nothing else in the accessibility tree (BUG-0028)`); it cannot pass until BUG-0029 is fixed, because the blocked screen crashes on web. Was: KNOWN_GAP test `KNOWN_GAP BUG-0028 keyboard Tab reaches the home screen hidden behind the blocked screen` in `frontend/e2e/us-0010-app-calls-api-as-signed-in-user.spec.ts`.
- Reproduced against the real API and local Supabase with Petar blocked (403 shown, body text included "Welcome" and "Try again").

## Re-verification (after 10dc400)
The code now renders only `BlockedScreen` while blocked, which fixes this by construction, but it could not be confirmed in the browser: BlockedScreen throws on web (BUG-0029). Status stays open until BUG-0029 is fixed and the test above passes.

## Suggested fix (optional)
When `blocked`, render only `BlockedScreen` instead of `children`, or mark the covered tree `inert` / `aria-hidden` and `importantForAccessibility="no-hide-descendants"`, and move focus to the blocked heading or Sign out button. Then flip the KNOWN_GAP test to assert focus never leaves the blocked screen.

## Verified fixed
Fixed by 10dc400 + 623f95a. Confirmed in a real browser with the real blocked Petar: focus lands on the blocked message, one button (Sign out), Tab/Shift+Tab never reach anything else, accessibility tree has only the alert and the button. Test: `AC4 blocked: Tab and Shift+Tab cannot leave the blocked screen...` (passes).
