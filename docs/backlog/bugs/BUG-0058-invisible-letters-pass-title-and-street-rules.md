---
id: BUG-0058
title: Invisible letters (Hangul filler, braille blank) pass the title and street rules and show as a blank request
story: US-0058
criterion: AC5
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. As a client, `POST /api/jobs` with `"title":"<U+3164><U+3164><U+3164>"` (three Hangul filler characters), or `"street":"<U+2800><U+2800>"` (braille blank), other fields valid.

## Expected
`400 validation_failed` naming `title` / `street` (the epic rule is 3 to 100 / 2 to 100 visible characters; BUG-0047 fixed the same class for names).

## Actual
`201`. The job is stored with a title that looks empty; workers and My requests will show a blank row. The rule only rejects Unicode categories Format, Line/Paragraph separator and control characters, not invisible letters (Lo: U+3164, U+115F, U+1160, U+2800 are Other_Letter/Other_Symbol).

## Evidence
- Failing test: `US_0057_to_0064_QaAdversarialTests.BUG_0058_Invisible_letters_such_as_hangul_filler_and_braille_blank_do_not_make_a_visible_title_or_street`
- Live: 201 for both on the local API.

## Suggested fix (optional)
In `RequestText.Required`, also require at least one visible character (not whitespace, not in a short deny list U+115F, U+1160, U+3164, U+FFA0, U+2800).

## Fix evidence
2026-12-18: RequestText now refuses invisible letters (U+034F, U+115F, U+1160, U+17B4, U+17B5, U+180B-180F, U+2800, U+3164, U+FFA0) anywhere in any text field, so a title or street made of them is 400. Tests BUG_0058_... and Invisible_letters_are_400_even_next_to_visible_text pass.

Verified live 2026-12-19 (qa-api): fixed build on the local API with real Storage; Debug full suite 1223/1223 green.
