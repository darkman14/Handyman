---
id: BUG-0103
title: Flaky backend tests - random test phone numbers collide on ix_users_phone (23505)
story: US-0077
criterion: n/a (test infrastructure)
severity: medium
status: closed
found-by: ci
---

## Steps to reproduce
1. Run the full backend suite repeatedly (CI on PR #45).
2. Test classes create thousands of users in one DB with phones like `"+38160" + Random.Shared.NextInt64(1_000_000, 9_999_999)` (9M values per prefix).

## Expected
Test data never collides; the suite is deterministic.

## Actual
Birthday collision now and then: `US_0077_to_0082_HireTests.Withdrawing_the_bid_being_hired_one_wins_the_other_gets_a_409` threw `23505 duplicate key value violates unique constraint "ix_users_phone"` (1529/1530 passed).

## Resolution
New `Infrastructure/TestPhones.cs` (process-wide Interlocked counter, prefix 38167, never equals seeded numbers). All random phone generators in ApiFactory and the US_0017, US_0022-0027 and US_0077-0082 test files now use it. Test code only.
