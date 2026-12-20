---
id: BUG-0063
title: On the request page "You can add up to 5 photos." never shows when the picked photos fill the last free slots, because "Add photos" unmounts with its notice
story: US-0063
criterion: AC1
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Sign in as a client with an Open request that has 2 photos and open its page (`/requests/{id}`).
2. Tap "Add photos" and pick 4 files at once (only 3 fit).

## Expected
The first 3 are kept and the message "You can add up to 5 photos." is shown (US-0063 AC1: "If I pick more than fit, the first ones up to 5 are kept and I see ..."; AC4: "the same way as in the form").

## Actual
3 photos are added (5 in total) and "Add photos" disappears, but no message is shown. The person is not told that the 4th file was dropped. On the new-request form the same pick shows the message (the form keeps `AddPhotos` mounted at 5 photos; test "AC1 picking 7 at once" passes).

## Evidence
- Failing test: `us-0063-client-adds-photos-to-a-request.spec.ts` "AC4 an Open request with fewer than 5 photos: Add photos tops up to 5 in total, then the button is gone".
- Cause: `RequestDetailScreen.tsx` renders `<AddPhotos>` only while `canAdd` (`room > 0`). After the upload the job has 5 photos, `canAdd` becomes false, `AddPhotos` unmounts and the `limit` notice held in `usePhotoPicker` state is lost. The failing run kept the 3 photos and showed no alert.

## Suggested fix (optional)
Keep the notice outside the conditional (for example always mount `AddPhotos` and let it hide only its buttons when `room` is 0, as `PhotosField` does), or lift the notice into `useAddPhotos`.

## Fix evidence
Fixed: `AddPhotos` stays mounted on the request page (room 0 hides only its buttons), so the limit notice survives. Jest: RequestDetail.test.tsx BUG-0063.
