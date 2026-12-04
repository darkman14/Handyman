---
id: BUG-0037
title: ReadDbContext can write: COMMIT inside a SELECT-prefixed command, or a new explicit transaction after a set_config bypass
story: US-0016
criterion: AC4
severity: medium
status: accepted-risk
found-by: qa-api
---

## Steps to reproduce
1. `read.Database.SqlQueryRaw<int>("select 1 as \"Value\"; commit; begin read write; delete from app.trades where name = {0}; commit", name)` (also `set session characteristics as transaction read write; commit; delete ...`, `select fn_that_set_config(); commit; delete ...`).
2. Or: OpenConnection, bypass the text guard (`U&"set\005fconfig"(...)` or a SQL function that calls set_config), commit, BeginTransaction, run a writing function.

## Expected
Refused or no row changed.

## Actual
Rows are deleted. The guard checks only the start of the text, so extra statements pass; the read-only re-assert runs after BEGIN, so it cannot protect a transaction begun on a connection whose session was switched. This is the same exploit as BUG-0004 by other routes, so BUG-0004 stays open. Needs raw SQL reaching ReadDbContext; no product code does that today.

## Evidence
`BUGFIX_Bug0004_ReadOnlyAttackTests.KNOWN_GAP_BUG_0037_*` (8 cases, passing today). Textual set_config variants, case variants, pooled-connection reuse, SET LOCAL, DO blocks and COMMIT-less multi-statements are all blocked.

## Suggested fix
Refuse any text with a semicolon outside literals (or use a single-statement parser), and run the read-only re-assert on connection state changes (BeginTransaction) or begin transactions as READ ONLY.

## Decision
Accepted as a documented risk (2026-12-04, owner decision). No product code sends raw SQL to ReadDbContext; the architecture rules and the read-only session guard stay as mitigation. A SELECT-only Postgres role would close it; revisit if raw SQL ever reaches the read context.
