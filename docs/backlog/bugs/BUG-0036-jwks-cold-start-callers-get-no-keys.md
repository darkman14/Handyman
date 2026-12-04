---
id: BUG-0036
title: Requests that arrive during the first JWKS download are rejected with 401
story: US-0019
criterion: AC5
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. Fresh process, JWKS download takes 500 ms. Send a second request with a valid token 150 ms after the first.

## Expected
Short wait for the in-flight download, then success.

## Actual
Only the refreshing caller gets keys; others get an empty set and 401. The app client treats a 401 after refresh as session ended, so a slow first download can sign users out after a deploy. Before the fix they blocked on the lock and succeeded.

## Evidence
`BUGFIX_Bug0013_JwksAttackTests.KNOWN_GAP_BUG_0036_callers_during_the_first_download_get_no_keys` (passing today).

## Suggested fix
When there is no snapshot at all, non-refreshing callers wait (bounded by the timeout) for the refresh; keep the no-wait path when cached keys exist.

## Resolution
With no snapshot, callers that do not hold the refresh flag wait for the first download (bounded by the request timeout). With cached keys nobody waits, and no lock is held during download. Test flipped; JwksCacheTests hanging-download test now expects a bounded wait; the cold-cache concurrency test uses 20 callers because each waiter blocks a pool thread.
