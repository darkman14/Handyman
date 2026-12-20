---
id: BUG-0057
title: One photo whose file is missing from Storage makes GET /api/jobs/{id} answer 500, so the whole request page fails
story: US-0063
criterion: AC3
severity: medium
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. As Ana, post a job and add 2 photos through the real flow (upload-url, PUT to the signed URL, confirm). `GET /api/jobs/{id}` answers 200.
2. Remove one of the two objects from the `job-photos` bucket (storage clean-up, an admin, a Storage incident). There is no API to delete a photo, so the row stays.
3. `GET /api/jobs/{id}` again.

## Expected
`200` with the job, its address and bids, and the photos that still exist (AC3: "the request page shows only the photos that really arrived, never a broken image"). A Storage hiccup on one photo must not take the page down.

## Actual
`500 server_error` ("Something went wrong. Try again."), every time, for ever. `GET /api/jobs/mine` still works (it does not sign photos). Live check on the local API with real Storage: deleted one object, the job answered 500. The same happens when Storage is down: `SupabaseStorage.GetSignedUrlAsync` calls `EnsureSuccessStatusCode` and `ClientJobProjection.Load` signs every photo with no error handling.

## Evidence
- Failing test: `US_0057_to_0064_QaAdversarialTests.BUG_0057_One_photo_whose_file_is_gone_from_storage_does_not_make_the_whole_request_page_fail`

## Suggested fix (optional)
In `ClientJobProjection.Load` catch a signing failure per photo and leave that photo out (log it); keep `photoCount` honest or count only signed ones.

## Fix evidence
2026-12-18: ClientJobProjection signs each photo inside a try/catch, logs a warning and leaves an unsignable photo out; GET /api/jobs/{id} answers 200 with the remaining photos (photoCount stays the stored count, which the 5-photo limit uses). Test BUG_0057_One_photo_whose_file_is_gone_from_storage_does_not_make_the_whole_request_page_fail passes.

Verified live 2026-12-19 (qa-api): fixed build on the local API with real Storage; Debug full suite 1223/1223 green.
