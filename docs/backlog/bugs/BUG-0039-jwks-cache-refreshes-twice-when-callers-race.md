---
id: BUG-0039
title: JwksCache can download the key set twice when concurrent callers race
story: US-0019
criterion: AC5
severity: low
status: fixed
found-by: user (CI)
---

## Steps to reproduce
1. Run the backend tests in CI (ubuntu runner). `BUGFIX_Bug0013_JwksAttackTests.A_burst_of_unknown_kids_causes_at_most_one_download_per_minute` failed once: `server.Calls` was 3, expected 2.
2. It did not reproduce locally in 10 repeated runs.

## Expected
After the key set is older than a minute, a burst of callers with unknown key ids causes exactly one more download.

## Actual
`GetKeys` decided to refresh from a snapshot it read earlier and only then tried to take the `_refreshing` flag. A caller that read the old snapshot, but took the flag after another caller had finished refreshing, downloaded again.

## Resolution
After taking the flag, `GetKeys` reads the current snapshot and decides again (`NeedsRefresh` and the back-off check) before downloading. The fix is on `fix/backend-hardening`. The race could not be reproduced locally, so the fix is confirmed by reasoning and by the existing test, which passed 10 of 10 repeated runs (36 JWKS tests each), not by a failing-then-passing run.
