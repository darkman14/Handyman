---
id: BUG-0025
title: Protected home screen is rendered in the DOM behind the loading overlay while signed out or restoring
story: US-0009
criterion: AC2
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Signed out in a browser, install a MutationObserver that watches `document.body.innerText` for "Welcome".
2. Open `http://localhost:8081/home` directly.
3. Wait for the sign-in screen.

## Expected
The protected route is not mounted (and fires no API calls) until the session is known and the user is allowed there.

## Actual
Partly fixed in 10dc400: while the session is restoring or a redirect is pending, `AuthGate` keeps the navigator mounted but wraps it in an `inert` / `aria-hidden` tree (verified: `inert` is set during the redirect and removed afterwards, also after sign-in and reload), so keyboard Tab and screen readers can no longer reach it.
Remaining (low): the protected route is still mounted behind the loading overlay, so its queries and API calls can fire before the redirect to sign-in. Today's placeholder home makes no personal call while signed out, but real protected screens will. (In the production static build the route chunk is lazy-loaded, so the mounted text is not reliably observable there.)

## Evidence
- Test: `KNOWN_GAP BUG-0025 protected screen is never exposed (inert and aria-hidden) behind the overlay while signed out` in `frontend/e2e/us-0009-stay-signed-in-and-sign-out.spec.ts` (passes; asserts the exposure part, not the mounting).

## Suggested fix (optional)
Render protected routes only when allowed, or have the protected screens' query hooks wait for `status === "signedIn"` (`enabled`), so nothing fires while covered.
