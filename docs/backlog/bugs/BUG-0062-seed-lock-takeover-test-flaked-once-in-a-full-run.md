---
id: BUG-0062
title: BUGFIX_Bug0018_SeedLockAttackTests "second host waiting on a crashed first host takes over" failed once in a full run
story: US-0004
criterion: AC2
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. `dotnet test backend -c Release --logger "console;verbosity=minimal"` on the E04 branch (about 1200 tests, the live API and local Supabase running).
2. Run 1 of 2: `BUGFIX_Bug0018_SeedLockAttackTests.A_second_host_waiting_on_a_crashed_first_host_takes_over_and_seeds_once` failed. Run 2: all green except the known BUG-0057/58/59/60 tests.

## Expected
The test passes on every run (a flaky test is a bug).

## Actual
Failed once at 52 s into the run, when many other test hosts and containers were busy; no failure message was captured (minimal verbosity). Likely timing: the takeover waits for the advisory lock with a fixed deadline, as in BUG-0009 / BUG-0040.

## Evidence
- Failing test: `BUGFIX_Bug0018_SeedLockAttackTests.A_second_host_waiting_on_a_crashed_first_host_takes_over_and_seeds_once` (1 failure in 2 full runs).

## Suggested fix (optional)
Re-run with `verbosity=normal` to capture the message; replace fixed delays by waiting on the lock state with a generous timeout.

## Fix evidence
2026-12-18: alone the test passed 12 of 12 runs (about 40 s each), so it only fails under load. Cause: the trigger slept a fixed 20 s and the waits for "first host inside the slow insert" and "second host queued" fell through after 30 s and 10 s without checking. On a busy machine the second host started late, the first host slept out its 20 s and finished without an error, and `(await first).ShouldNotBeNull()` failed. Fix: the trigger sleeps 300 s (the test kills it anyway), both waits allow 120 s and are asserted, so a slow machine waits instead of passing or failing by timing. Two full Debug runs green (1223 tests).

Verified live 2026-12-19 (qa-api): fixed build on the local API with real Storage; Debug full suite 1223/1223 green.
