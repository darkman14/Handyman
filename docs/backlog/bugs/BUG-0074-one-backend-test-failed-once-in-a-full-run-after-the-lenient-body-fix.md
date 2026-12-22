---
id: BUG-0074
title: One backend test failed once in a full run (1331 of 1332); not reproduced in the next 4 runs
story: US-0072
criterion: AC1
severity: low
status: not-reproduced
found-by: tech-lead
---

## Steps to reproduce
`dotnet test backend -c Debug` right after backend-dev's BUG-0072/0073 fix, while backend-dev's agent may still have been running its own test run on the same machine.

## Actual
One run reported `Failed: 1, Passed: 1331`. The failing test's name was not captured (output was filtered). Four later full runs (1332 of 1332 each) and backend-dev's own run were green.

## Watch
If it happens again, capture the failing test name from the trx file (`--logger "trx"`) and fix the cause. Suspect shared-machine load or a timing assumption in a concurrency test (advisory locks, parallel bids).
