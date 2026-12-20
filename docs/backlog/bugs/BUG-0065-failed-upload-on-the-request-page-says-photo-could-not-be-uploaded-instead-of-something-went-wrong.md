---
id: BUG-0065
title: A server error while adding photos on the request page shows "1 photo couldn't be uploaded. Try again." instead of the specified "Something went wrong. Try again."
story: US-0064
criterion: AC4
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Open an Open request of a client and tap "Add photos" with one valid JPEG.
2. Let `POST /api/jobs/{id}/photos/upload-url` answer `500` (the test mocks the route).

## Expected
US-0064 UI notes: "other errors -> 'Something went wrong. Try again.'".

## Actual
The alert reads "1 photo couldn't be uploaded. Try again." (`photoErrorMessage` falls back to the `failedOne` / `failedMany` strings). Understandable, but it differs from the story text, and the copy is not in the story's string list.

## Evidence
- Failing test: `us-0064-photo-rules-enforced-by-api.spec.ts` "other errors on the request page say "Something went wrong. Try again." (US-0064 UI notes)".

## Suggested fix (optional)
Either use `en.requests.photos.uploadError` for unknown errors, or have the PO accept the "N photos couldn't be uploaded" wording and update the story (then change this test). Low priority.

## Fix evidence
Fixed: `photoErrorMessage` falls back to 'Something went wrong. Try again.'; the 'N photos couldn't be uploaded' strings are removed. Jest: RequestDetail.test.tsx BUG-0065.
