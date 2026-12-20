---
id: BUG-0067
title: Tapping "Post request" while picked photos are still being shrunk posts the request without them, silently
story: US-0063
criterion: AC2
severity: medium
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Sign in as a client, open "Post request", fill a valid request.
2. Pick photos and tap "Post request" at once, before the thumbnails appear (the app shrinks each photo to 2000 px JPEG first; on a phone this takes seconds).

## Expected
The request is posted with the photos, or the button waits until they are ready.

## Actual
The request is posted with no photos and no message. Seen as two intermittent e2e failures in `us-0063` (AC2 "Uploading photo n of 2" never shown; AC3 5xx banner missing). The trace showed `POST /api/jobs` 201 and no upload-url, PUT or confirm call.

## Fix evidence
Fixed. The form's submit button is disabled while the picker is busy and `onValid` ignores a submit in that state (`AddPhotos` reports `onPickingChange`, `PostRequestScreen` holds it). Jest: PostRequest.test.tsx "does not post while a picked photo is still being prepared". Full e2e 343/343 three times.
