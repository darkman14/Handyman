---
id: BUG-0031
title: Blocked user is bounced between / and /home by AuthGate, calling GET /api/me hundreds of times
story: US-0010
criterion: AC4
severity: high
status: fixed
found-by: qa-app
fixed-by: 623f95a
---

## Steps to reproduce
1. Block Petar (`blocked_at = now()` for +381600000204) or mock `GET /api/me` to answer `403 user_blocked`.
2. Sign in as Petar in the web app with the BUG-0029 crash worked around.

## Expected
The blocked screen is shown and the API is called a small bounded number of times.

## Actual
While blocked, AuthGate kept a redirect target, so the app looped between `/` and `/home` and called `GET /api/me` hundreds of times (API and CPU load, flicker).

## Fix
623f95a: while blocked, AuthGate has no redirect target.

## Regression test
`AC4 blocked user does not make the app loop: GET /api/me is called a bounded number of times (BUG-0031)` in `frontend/e2e/us-0010-app-calls-api-as-signed-in-user.spec.ts` (at most 4 calls after settling, no further calls in the background). Real browser with real Petar: 1 call in 4 s.
