---
id: BUG-0102
title: My bids label for the accepted bid on a Done job changed from "Hired" to "Job finished"; US-0075 AC1/AC2 and its e2e still say "Hired"
story: US-0085
criterion: AC3
severity: low
status: closed
found-by: qa-app
---

## Steps to reproduce
1. Sign in on web as a worker whose accepted bid is on a job that is Done (seed: Jelena, "Washing machine will not spin" / any Done job).
2. Open home, My bids.

## Expected
Per US-0075 AC1/AC2 (still in the backlog) the accepted bid reads "Hired". US-0085 does not mention My bids.

## Actual
Commit 52acc1e (`bidUtils.ts` `bidStatusLabel`: accepted + jobStatus done -> `bids.status.finished`) shows "Job finished". Sensible copy, but undocumented, and the regression spec `us-0075-worker-sees-my-bids.spec.ts` "AC1 Jelena sees both bids newest first ..." fails on `expect(done).toContain('Hired')`.

## Evidence
- Failing: `us-0075-worker-sees-my-bids.spec.ts:76` (all other 73 regression tests green).

## Suggested fix (optional)
Decide the copy. If "Job finished" is wanted: record it in the US-0075 AC1/AC2 (and the US-0085 UI notes) and update the us-0075 spec and any Jest test; otherwise revert the label to "Hired". No product change needed for US-0085 itself.

## Resolution
Label reverted to "Hired" in commit 0c75516 (copy stays as US-0075 specifies); us-0075 spec passes (6 of 6).
