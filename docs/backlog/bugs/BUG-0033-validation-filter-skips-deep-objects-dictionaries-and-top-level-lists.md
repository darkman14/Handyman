---
id: BUG-0033
title: ValidationFilter skips invalid data nested deeper than 8 levels, in dictionary values, in lists of lists and in top-level list bodies
story: US-0017
criterion: AC4
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
Test-only endpoints (`/api/qv/...` in `BUGFIX_ProblemDetailsAndValidationAttackTests`), records with `[Range(1,5)] Stars`:
1. POST a recursive object `{stars:3, child:{stars:3, child: ... {stars:99}}}` with the bad leaf 12 levels deep.
2. POST `{ "map": { "a": { "stars": 99 } } }` to a record with `Dictionary<string, Leaf> Map`.
3. POST `{ "rows": [[ { "stars": 99 } ]] }` to a record with `List<List<Leaf>> Rows`.
4. POST `[ { "stars": 99 } ]` to an endpoint whose body parameter is `List<Leaf>`.

## Expected
400 `validation_failed` (or, for the depth limit, a 400 saying the payload is too deep), handler not called. Handlers are told to trust their input (US-0017 AC4).

## Actual
All four return 200 and the handler runs with invalid data. The fix for BUG-0007 walks nested objects and collections of objects but:
- `ValidateObject` returns silently when `depth > MaxDepth (8)`, so the limit fails open instead of rejecting.
- Dictionary values: items are `KeyValuePair` structs, `IsRequestObject` requires a class, so they are skipped.
- A collection inside a collection: the inner `List` lives in the `System` namespace and is skipped by `IsRequestObject`.
- A top-level argument that is a collection is not walked at all (only complex objects are).
- Also `IsRequestObject` does `type.Namespace!.StartsWith`: a nested type without a namespace would throw a NullReferenceException (500); not reproduced, request records are namespaced.

## Evidence
- Passing pin tests (KNOWN_GAP): `BUGFIX_ProblemDetailsAndValidationAttackTests.KNOWN_GAP_BUG_0033_invalid_data_below_the_depth_limit_reaches_the_handler` and `...KNOWN_GAP_BUG_0033_dictionary_values_matrix_rows_and_top_level_lists_are_not_validated`. Flip them to expect 400 and 0 handler calls when fixed.
- Impact is low today: no real endpoint has such shapes yet; it matters once a request contains a dictionary or a deep structure.

## Suggested fix (optional)
When depth exceeds the limit add an error (for example key `""`, "too deeply nested") instead of returning. Walk `IDictionary` values and recurse into enumerables of enumerables; treat a collection argument as a root to walk. Keep request records flat and add an architecture test until then.
