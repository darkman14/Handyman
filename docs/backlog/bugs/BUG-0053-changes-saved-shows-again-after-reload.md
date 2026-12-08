---
id: BUG-0053
title: "Changes saved" is kept in the URL and shows again after a reload
story: US-0026
criterion: AC1
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Edit the name and tap Save changes: the profile shows "Changes saved".
2. Reload the page (or copy the address and open it later).

## Expected
"Changes saved" is a one-time confirmation.

## Actual
The URL is `/profile?saved=1`, so the banner shows again after every reload and in a shared link, and it never goes away on that screen.

## Evidence
- Failing test (expected failure): `us-0026-edit-name-and-bio.spec.ts` > `UI "Changes saved" does not come back when the profile page is reloaded`
- Verified 2026-12-08: test passes once it waits for the URL to become `/profile` (the param is cleared a moment after the banner shows; reloading in that first instant would still repeat it, accepted).

## Suggested fix (optional)
Show the confirmation from navigation state or a short-lived store value instead of a search param, or clear the param (`router.setParams({ saved: undefined })`) after showing it.
