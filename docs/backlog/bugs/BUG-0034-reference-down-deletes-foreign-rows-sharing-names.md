---
id: BUG-0034
title: ReferenceData Down deletes foreign areas that only share names with reference rows
story: US-0018
criterion: AC4
severity: low
status: open
found-by: qa-api
---

## Steps to reproduce
1. Before Up: city Nis -> municipality Vračar -> neighborhood Čubura (foreign). Or two cities named Beograd.
2. Migrate Up, then Down.

## Expected
Foreign neighborhood under another city's Vračar stays; the second foreign Beograd stays.

## Actual
The foreign Čubura (parent Vračar under Nis) is deleted: the neighborhood delete matches (municipality name, name) without requiring the municipality to be under Beograd. With two Beograd cities Up adopts the lowest id, Down deletes both.

## Evidence
`BUGFIX_Bug0012_ReferenceDataDownAttackTests.KNOWN_GAP_BUG_0034_*` (2 tests, passing today). BUG-0012 scenarios (foreign row on a reference id, child areas, referenced rows, adopted trades, Up/Down/Up) all pass.

## Suggested fix
Join the municipality to its parent `p2` with kind City and name Beograd; delete only the city that carries the reference tree.
