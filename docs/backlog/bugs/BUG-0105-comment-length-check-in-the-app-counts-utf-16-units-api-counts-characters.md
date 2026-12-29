---
id: BUG-0105
title: The rating form refuses a comment of 300 emoji ("Keep the comment under 500 characters") that the API accepts
story: US-0088
criterion: AC4
severity: low
status: closed
found-by: qa-app
---

## Steps to reproduce
1. Web, sign in as Ana, open a Done job she has not rated.
2. Pick 4 stars, type or paste 300 times the thumbs-up emoji (300 characters, 600 UTF-16 units).
3. Tap "Submit rating".

## Expected
The comment is sent: it is 300 characters, under the 500 limit (the API counts characters, `EnumerateRunes().Count()` in `RateJob.cs`).

## Actual
"Keep the comment under 500 characters" shows and nothing is sent. `RatingSection.tsx` compares `trimmed.length` (UTF-16 code units) with 500, so 251 emoji or more are refused although the API would accept up to 500. Accented letters (Serbian) are not affected; only emoji and other characters outside the BMP.

## Evidence
- `frontend/e2e/us-0088-rate-each-other.spec.ts` "AC4 a comment that is short in characters but long in UTF-16 (300 emoji) is accepted, like the API accepts it" fails.

## Suggested fix (optional)
Count code points in the app, for example `[...trimmed].length > MAX_COMMENT`, so the form and the API agree.

## Resolution

Fixed in `RatingSection.tsx`: the comment length is counted in characters (code points), as the API does, so 300 emoji are accepted and 501 are refused. Unit test added in `Rating.test.tsx`. Re-verified by the US-0088 e2e spec (green).
