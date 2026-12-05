---
id: BUG-0045
title: US-0007 AC2 real-Supabase e2e test fails every full run on the per-number OTP rate limit
story: US-0007
criterion: AC2
severity: low
status: fixed
found-by: frontend-dev (e2e run during US-0021)
---

## Steps to reproduce
1. Run the whole web e2e set with `--retries=0` against local Supabase.
2. `US-0007 AC2 real local Supabase accepts a seeded number and reaches the code screen` fails with "Too many attempts. Try again in a minute." in every run.

## Expected
The test passes in a full run.

## Actual
It requests a real code for Ana (+381600000201). Five specs use Ana's number and the local OTP rate limit is per number, so the request is refused.

## Resolution
The test now uses Nikola's number (+381600000202), which no other spec requests a code for. It only checks that a seeded number reaches the code screen, so nothing else changes. Test-only fix.
