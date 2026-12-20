---
id: BUG-0064
title: A non-image file (text, PDF) picked as a photo on web shows "Something went wrong. Try again." instead of "This file can't be added..."
story: US-0064
criterion: AC4
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Sign in as a client with an Open request and open its page (or the new-request form).
2. Tap "Add photos" and, in the browser file dialog, choose "All files" and pick `notes.txt` (text/plain) or `doc.pdf` (application/pdf). (Tests do this with Playwright `setFiles`, which bypasses the `accept` filter.)

## Expected
"This file can't be added. Use a JPEG, PNG, WebP or HEIC photo up to 10 MB." (US-0064 AC4 and its UI notes); nothing appears as a photo.

## Actual
The red alert says "Something went wrong. Try again." Nothing is added, so the data is safe, but the message sends the person to retry the same file. Over-10-MB files get the right message (the API's 400 is mapped); files the picker itself rejects do not.

## Evidence
- Failing test: `us-0064-photo-rules-enforced-by-api.spec.ts` "AC4 a text file, an SVG and a PDF are refused with the file message and never appear as a photo" (fails on `notes.txt`).
- `expo-image-picker` on web throws `Unsupported file type: text/plain. Only images and videos are supported.`; `usePhotoPicker.pick` catches every error and sets the `error` notice (`uploadError` text).

## Suggested fix (optional)
In `usePhotoPicker` map an "unsupported file type" rejection (or check the picked file's type before it is passed on) to a new `invalid` notice with the AC4 text. Keep `error` for real failures.

## Fix evidence
Fixed: `usePhotoPicker` maps the picker's 'Unsupported file type' rejection to the `invalid` notice with the AC4 text; other failures keep 'Something went wrong'. Jest: RequestDetail.test.tsx BUG-0064 (2 tests).
