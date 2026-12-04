---
id: BUG-0035
title: JwksCache replaces good keys with a valid but empty JWKS (200 {} or {"keys":[]})
story: US-0019
criterion: AC5
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. Cache has key k1. Endpoint (or a proxy) answers 200 with `{}`, `{"keys":[]}` or `{"error":...}` on the next refresh.

## Expected
Last good keys keep being served (as for 500 and malformed JSON).

## Actual
Snapshot is replaced by an empty set; every signed-in request gets 401 until the next successful refresh (one minute at the earliest, only when an unknown kid arrives).

## Evidence
`BUGFIX_Bug0013_JwksAttackTests.KNOWN_GAP_BUG_0035_an_empty_but_valid_key_set_replaces_the_good_keys` (3 cases, passing today).

## Suggested fix
Treat a key set with no signing keys as a failed refresh.

## Resolution
A key set with no signing keys is treated as a failed refresh (last good keys kept, back-off starts). Tests flipped.
