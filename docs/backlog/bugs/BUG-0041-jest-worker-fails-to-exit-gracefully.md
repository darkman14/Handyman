---
id: BUG-0041
title: Jest prints "A worker process has failed to exit gracefully" on every full run
story: US-0010
criterion: -
severity: low
status: fixed
found-by: tech lead (frontend run during US-0021)
---

## Steps to reproduce
1. `cd frontend && npm test -- --silent` on a clean `develop` (130 tests): the warning is printed. It is also printed with the US-0021 changes (147 tests).
2. `--detectOpenHandles` on `AuthGate.test.tsx` alone shows nothing, so the leak comes from another suite or only appears with several workers.

## Expected
Jest exits cleanly without force-exiting a worker.

## Actual
A worker is force-exited, which means a test leaks a timer or handle. It is the same family as BUG-0015 and BUG-0032 and can turn into a CI timeout.

## Notes
Not caused by US-0021. Find the suite with `npx jest --detectOpenHandles --runInBand`, then clear the timer or add `.unref()`.
