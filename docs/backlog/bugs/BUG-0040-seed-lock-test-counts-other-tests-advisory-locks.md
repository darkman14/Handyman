---
id: BUG-0040
title: The seed-lock test counts advisory locks of other databases and fails when tests run in parallel
story: US-0004
criterion: AC2
severity: low
status: fixed
found-by: tech lead (backend run during US-0021)
---

## Steps to reproduce
1. Run the full backend suite. `BUGFIX_Bug0018_SeedLockAttackTests.Twelve_hosts_starting_at_once_leave_exactly_one_sample_set_and_repeats_change_nothing` failed once: `pg_locks` advisory count was 2, expected 0.
2. The test passes alone (4 of 4) and in most full runs.

## Expected
The test checks only the locks of its own database.

## Actual
`pg_locks` is server-wide. Other tests' EF migrations take advisory locks in their own databases on the same Postgres server, so the count races with them.

## Resolution
The three `pg_locks` queries in `BUGFIX_BackendHardeningAttackTests.cs` now filter on `database = (SELECT oid FROM pg_database WHERE datname = current_database())`. The full suite passed 3 of 3 runs afterwards (871 each). A test-only fix; no product code was wrong.
