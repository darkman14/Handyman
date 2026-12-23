---
name: e06-hire-qa-notes
description: E06 hire QA findings, live-probe recipe that worked (dev-token on 5080 OK, node for JSON, Npgsql cleanup), tooling traps
metadata:
  type: feedback
---

- E06 hire API was clean (no bugs): per-job advisory lock `JobLock` taken first in hire/bid/withdraw; hire races held in 25x loops. Carry to E07: cancel must take JobLock.
- Dev DB has no seeded jobs; live probes create "QAAPI job" via Ana (+381600000201, trade 1045 area 108 matches Jelena/Nikola). Cleanup with a temp xunit class using Npgsql with `QA_DB` env from `npx supabase status -o env` (DB_URL), delete bids, null accepted_bid_id, delete jobs; then delete the probe file.
- Live 5080 accepted dev-token tokens this time (no issuer trap). node is available for JSON (no python).
- Non-GUID job id gives generic 404 `not_found` (project convention, tested elsewhere), stories saying `job_not_found` are imprecise.
- Pending worker without bid gets 403 worker_not_approved on any existing non-blocked job (existence probe, spec'd by E06 Q6).
- Trap: a JS String.replace with a `$`-containing/regex-multiline edit corrupted story files; edit tables line-by-line (split on newline) instead of regex replace.
