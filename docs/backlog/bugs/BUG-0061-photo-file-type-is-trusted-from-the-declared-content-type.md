---
id: BUG-0061
title: A PDF (or any bytes) uploaded as image/jpeg is accepted as a photo; the file content is never checked
story: US-0064
criterion: AC4
severity: medium
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. As Ana on an Open job: `POST /api/jobs/{id}/photos/upload-url` with `{"contentType":"image/jpeg","sizeBytes":100}`.
2. `PUT` the returned `uploadUrl` with header `Content-Type: image/jpeg` and the body `%PDF-1.4 fake pdf content here`.
3. `POST /api/jobs/{id}/photos` with the returned path.

## Expected
AC4: "a file that is not an allowed image type ... is refused and never appears as a photo". The test notes list "a `.jpg` name with PDF content" as an edge case.

## Actual
Step 2 answers 200 and step 3 answers `201`; the PDF text is a photo of the job and its signed URL is returned with `Content-Type: image/jpeg`. Storage and `GetInfoAsync` only know the declared MIME type, and the handler compares only that. (Wrong declared MIME types such as text/plain, image/svg+xml, and more than 10 MiB are correctly stopped by the bucket: 400/413 from Storage, and confirm answers 400 path "The file was not uploaded".)

## Evidence
- Live local API, real Storage, 2026-12-18: the PUT and confirm above both succeeded. No automated test: the fake storage in tests only carries a declared type, so the gap cannot be shown there.

## Suggested fix (optional)
At confirm time download the first bytes (Storage `Range` request or `object/authenticated`) and check the magic numbers for JPEG, PNG, WebP (RIFF....WEBP) and HEIC/HEIF (`ftyp`); delete and refuse otherwise.

## Fix evidence
2026-12-18: IBlobStorage.ReadHeadAsync (Storage GET object/authenticated with Range, first 16 bytes). Confirm checks the magic bytes (JPEG, PNG, WebP, HEIC/HEIF ftyp) against the declared type; a mismatch deletes the object and answers 400 naming path. Tests Confirming_a_file_whose_real_content_is_not_the_declared_image_type_is_400_and_the_file_is_deleted (PDF as jpeg, jpeg as png, ...) pass; the Storage Range call is not yet checked against real Supabase.

Verified live 2026-12-19 (qa-api): fixed build on the local API with real Storage; Debug full suite 1223/1223 green.
