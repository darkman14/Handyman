---
name: e07-finish-cancel-qa-notes
description: E07 finish/cancel/race QA (US-0085/86/87): what held, the one bug pattern, how races were tested
metadata:
  type: feedback
---

- Weak spot: worker-facing handlers that branch on `bid is null` for visibility (CancelJob.ByWorker) skip the 404 check for rejected/withdrawn bidders and leak 403 not_allowed instead of 404 (BUG-0101). Existing dev tests may assert the wrong 403; check dev tests against the AC text, not just that they pass.
- Races: JobLock + 20-round Task.WhenAll loops on fresh CancelScene data were stable across two full runs (1530 tests). CancelScene (Acceptance/CancelScene.cs) is the reusable hermetic builder.
- Live 5080 probes with dev-token OK; only non-mutating calls (unknown job id) to avoid rating_pending leftovers. Dev API rate limits (429) after many token calls.
- Board/story files are CRLF; node line-split edits drop the trailing CR on edited lines (harmless).
