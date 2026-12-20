---
id: BUG-0068
title: An SVG picked on web is redrawn by the browser and stored as a JPEG photo instead of being refused
story: US-0064
criterion: AC4
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. On web, open a request and pick `logo.svg` (image/svg+xml) with "Add photos".

## Expected
"This file can't be added. Use a JPEG, PNG, WebP or HEIC photo up to 10 MB." and no photo.

## Actual
The browser decoded the SVG, `shrinkPhoto` re-encoded it as JPEG and it was stored as a photo.

## Fix evidence
Fixed. `shrinkPhoto` leaves a file whose declared type is not JPEG, PNG, WebP, HEIC or HEIF untouched so the API refuses it. Jest: `src/lib/shrinkPhoto.test.ts`. The stale HEIC e2e spec (fake bytes, now rightly refused by the API's content check) was updated to a real HEIC header.
