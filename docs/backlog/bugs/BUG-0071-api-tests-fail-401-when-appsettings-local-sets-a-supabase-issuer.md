---
id: BUG-0071
title: Backend tests that sign in fail with 401 when a developer's appsettings.Local.json sets Supabase:Issuer
story: US-0001
criterion: AC4
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. Have `Supabase:Issuer` set in `backend/src/Handyman.Api/appsettings.Local.json` (needed for local dev tokens since BUG-0019).
2. Run `dotnet test backend`.

## Expected
Tests are hermetic: the test host ignores local settings.

## Actual
`ApiFactory` overrides Url, JwtSecret, connection string and seeding but not the issuer, so test tokens (issuer `http://test.local/auth/v1`) get `401` and about 130 of 165 sampled authenticated tests fail.

## Fix evidence
`Supabase:Issuer` is set to empty in every test host: ApiFactory, the hosts in BUGFIX_Bug0013_JwksAttackTests (JwksApi), US_0003 SeedingFactory and US_0006 QaFactory. The four remaining tests pass with a local issuer set; `dotnet test backend -c Debug` is green.

Earlier note: Fixed in test infrastructure: `ApiFactory` sets `Supabase:Issuer` to an empty value in its in-memory configuration (one line, `backend/tests/Handyman.Api.Tests/Infrastructure/ApiFactory.cs`).

## Note
Related environment finding, not a product bug: the API running on port 5080 answered `401` to fresh `dev-token.sh` tokens (valid signature, `iss` `http://127.0.0.1:54321/auth/v1`). The same build with `Supabase__Issuer=http://127.0.0.1:54321/auth/v1` on another port accepted them. Check the issuer setting of the process on 5080.

## Still open (resolved, see below)
Four tests build their own host or call the dev stack and still fail with the local settings: `BUGFIX_Bug0013_JwksAttackTests` (2 tests), `US_0003_SeededUsersSignInLocallyTests.AC4_seeded_id_is_returned_by_get_me_for_a_token_with_that_sub`, `US_0006_QaExploratoryTests.Owners_can_call_me_and_public_endpoints_do_not_expose_the_sample_jobs`. They fail the same way before and after the `ApiFactory` change. Full run: 1328 tests, 1321 pass, 7 fail (the 4 above plus the 3 BUG-0069/0070 tests).
