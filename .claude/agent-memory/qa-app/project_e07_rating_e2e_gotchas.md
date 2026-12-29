---
name: e07-rating-e2e-gotchas
description: Traps for the E07 rating specs (us-0088/0090): helpers, log location, serial mode, averages restore
metadata:
  type: project
---

- `e2e/e88-helpers.ts` `mkJob(key, {status, ratings, hired, rejected})` builds job + bids + ratings in ONE sql statement (circular FK is fine inside one CTE); create fixtures lazily per test, cleanup in afterAll, snapshot/restore rating_sum/count of the touched users (closing via the API moves averages).
- Playwright wipes `e2e/artifacts` at start: never put the nohup log there; use the scratchpad. `test.describe.configure({mode:'serial'})` skips everything after the first failure: only use it for chained tests.
- The Gate needs a client/worker pair that owns exactly one Done job (Petar + Marko, Electrical, Bezanijska kosa); Ana/Nikola accumulate Done jobs in other tests.
- Regression bundle 0075/77/83/84/85/96/62/80/81/82 = 94 tests, ~51 min. Killing a stray run: taskkill //PID <node pid> //T (by PID, never by image name).
- Web: Space does not activate role=radio stars (BUG-0104); form length check counts UTF-16 (BUG-0105).
