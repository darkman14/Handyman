---
id: BUG-0029
title: Blocked screen crashes the whole web app to a blank page (findNodeHandle is not supported on web)
story: US-0010
criterion: AC4
severity: high
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Block Petar (`update app.users set blocked_at = now() where phone = '+381600000204'`), or mock `GET /api/me` to answer `403 {"code":"user_blocked"}`.
2. Use a fresh web build that includes commit 10dc400 (`expo export --platform web`, served statically on 8081).
3. Sign in as Petar (code 123456).

## Expected
The full-screen "Your account has been blocked. Contact support." message with one Sign out button (AC4).

## Actual
The page goes completely blank (only the `<noscript>` text remains in the body). The console shows an uncaught error: `findNodeHandle is not supported on web. Use the ref property on the component instead.` It comes from the new `useEffect` in `BlockedScreen` (`findNodeHandle(messageRef.current)` runs on web). React unmounts the whole tree, so the blocked user sees no message and no Sign out button, and every web user who is blocked is stuck on a white page. Regression introduced by the BUG-0028 fix; all AC4 web tests fail.

## Evidence
- Screenshot: `frontend/e2e/artifacts/bug-0029-blocked-blank.png`
- Reproduced with the real API and Petar blocked, and with a mocked 403.
- Failing tests: the AC4 tests in `frontend/e2e/us-0010-app-calls-api-as-signed-in-user.spec.ts`.

## Suggested fix (optional)
Do not call `findNodeHandle` on web. Put the native-only focus call in a `*.native.ts` helper (with a no-op or `ref.focus()` in `*.web.ts`), or guard with `Platform.OS !== 'web'`. Add a Jest/web render test of BlockedScreen so a web crash is caught.

## Verified fixed
Fixed by 623f95a (platform hook `src/lib/useFocusOnMount.*`). On a fresh web build the blocked screen renders on web, with the real blocked Petar and with a mocked 403. All AC4 tests pass.
