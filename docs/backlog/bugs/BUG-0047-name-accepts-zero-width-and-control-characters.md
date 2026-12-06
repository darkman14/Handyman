---
id: BUG-0047
title: Name accepts zero-width characters and line breaks, so "a" + zero-width space passes the 2-character minimum
story: US-0022
criterion: AC3
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. `PUT /api/me` as a new user with `{"role":"client","name":"a​"}`; also `"​​ab"` and `"Ana\nMar"`.

## Expected
`400 validation_failed` naming `name`: the name looks like one character (or has a line break in it) and the rule is "2 to 60 characters, any letters" after trimming.

## Actual
`200`; the profile is stored with the invisible characters (and the line break), and returned as is by `GET /api/me`. Names such as "a" + ZWSP show up as a one-letter name in every later screen (bids, job cards) and can be used to impersonate or to render badly. NBSP at the ends is trimmed correctly.

## Evidence
- Failing test: `US_0022_to_0027_QaAdversarialTests.Name_made_only_of_zero_width_or_control_characters_beside_one_letter_is_refused`.

## Suggested fix (optional)
In `SaveMe.ValidName`, count only visible characters (skip `Rune` categories Format, Control, Surrogate-unpaired) and reject control characters inside the name.

## Resolution
`SaveMe.ValidName` refuses control characters and Unicode format characters (zero-width space/joiner, BOM) anywhere in the name, besides the existing 2 to 60 length and one-letter rules. Serbian letters, apostrophe, hyphen, space and emoji still pass. Tests: `US_0022_to_0027_QaAdversarialTests`.
