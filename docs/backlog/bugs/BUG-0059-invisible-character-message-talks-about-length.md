---
id: BUG-0059
title: Rejecting an invisible character in a one-character-minimum field says "at most 10 characters"
story: US-0058
criterion: AC5
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. `POST /api/jobs` with `"houseNumber":"5<U+200B>"` (zero-width space), other fields valid.

## Expected
`400` naming `houseNumber` with a message about the characters used.

## Actual
`400` with "Enter a value of at most 10 characters." although the value is 2 characters long. `RequestText.Required` picks its message from `min == 1` and ignores that the cause may be a control or invisible character. A user will be told to shorten a value that is already short.

## Evidence
- Failing test: `US_0057_to_0064_QaAdversarialTests.BUG_0059_The_message_for_an_invisible_character_in_the_house_number_does_not_talk_about_length`

## Suggested fix (optional)
Use one message that covers both: "Enter 1 to 10 characters, without control characters."

## Fix evidence
2026-12-18: one message for every text-field rejection: 'Enter 1 to 10 characters, without control or invisible characters.' Test BUG_0059_... passes.

Verified live 2026-12-19 (qa-api): fixed build on the local API with real Storage; Debug full suite 1223/1223 green.
