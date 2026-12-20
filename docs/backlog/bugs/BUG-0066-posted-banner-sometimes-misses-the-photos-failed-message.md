---
id: BUG-0066
title: After a post whose photo uploads all fail, the home banner intermittently shows plain "Request posted" instead of "Request posted, but N photos couldn't be uploaded..."
story: US-0063
criterion: AC3
severity: medium
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Sign in as a client (new client on +381600000303 or Petar), open "Post request", fill a valid request, pick 2 photos.
2. Make the photo calls fail fast: `POST /api/jobs/{id}/photos/upload-url` answers `500` (Playwright route, both photos).
3. Tap "Post request". The job is created; the app goes to home.

## Expected
Banner "Request posted, but 2 photos couldn't be uploaded. Open the request to try again." (US-0063 AC3), every time.

## Actual
Intermittent. In a repeat run of the same test (3 runs) 1 passed and 2 failed: the home shows only the alert "Request posted" and the person is never told that the photos are missing (the request page then says "No photos yet"). A single hand-driven run with request logging showed the right banner. The same scenario with a failing Storage PUT (slower failure) passed in the full run. Suspect a race between `router.replace(postedRoute(failed))` and the Home screen reading `posted` / `failed`: a plain "Request posted" is what `postedMessage(0)` returns, so `failed` was read as missing at the moment the one-shot effect in `HomeScreen` ran, before both params were present, or the effect ran for a stale route instance.

## Evidence
- Failing test: `us-0063-client-adds-photos-to-a-request.spec.ts` "AC3 mocked: the upload-url call fails (5xx) and so does the confirm call: the request stays, banner for 2 photos, no broken image" (failed in the full run and in 2 of 3 repeats; error-context shows `alert "Request posted"` only).
- Screenshot: `frontend/e2e/artifacts/us-0063-client-adds-photos-31905-or-2-photos-no-broken-image-chromium-repeat1/test-failed-1.png`

## Suggested fix (optional)
Do not depend on two separate query params being applied together: pass one param (for example `posted=2` meaning "2 photos failed", `posted=0` for none), or hold the result in a small in-memory store the Home screen reads once. Check how `useLocalSearchParams` behaves when `replace` targets a route that is already mounted under the form (Home stays mounted below the form).

## Fix evidence
Fixed. Root cause: home read two params (`posted`, `failed`); `setParams` clearing them is not atomic, so a render with `posted=1` and no `failed` re-ran the effect and replaced the failure banner with plain 'Request posted'. Now one param, `posted=<failed count>`. Jest: MyRequests.test.tsx BUG-0066.
