---
name: rating-endpoint-design
description: How POST /jobs/{id}/rating updates averages and checks body; gotchas found while building US-0088/0089/0091
metadata:
  type: project
---

Rating averages move only on close, via `UPDATE app.users SET rating_sum = rating_sum + x` in the command transaction, ratee ids in ascending order (same lock order for two jobs of the same pair, no deadlock). Per-job advisory lock (JobLock.Take) serializes the two raters.

Body is read last (after 404/409), `LenientBody.KindOf("stars")` rejects "4" because web JSON defaults read numeric strings as ints.

**Why:** the story's check order puts validation_failed after job_not_found/job_not_done/already_rated.
**How to apply:** test jobs that go through projections need an area with a parent municipality (area join fails otherwise, 500). SchemaTests lists exact table columns; update when adding columns.
