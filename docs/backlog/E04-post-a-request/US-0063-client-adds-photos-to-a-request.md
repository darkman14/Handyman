---
id: US-0063
title: Client adds photos to a request
epic: E04
feature: F04.3
status: done
---

## Story
As a client with a leaking pipe under the sink, I want to add a few photos to my request, so that a plumber can see the problem and judge it before driving over.

## Acceptance criteria
- **AC1** Given I am on the new-request form, when I tap "Add photos", then I can pick photos from my library (on phones also "Take photo"; on the web a file picker). The chosen ones show as thumbnails with a "Remove photo" button and a counter "2 of 5". At 5 photos "Add photos" is hidden. If I pick more than fit, the first ones up to 5 are kept and I see "You can add up to 5 photos."
- **AC2** Given I picked 2 photos and filled a valid request, when I tap "Post request", then the job is created. Each photo is uploaded through a signed upload URL from `POST /api/jobs/{id}/photos/upload-url` into the private bucket `job-photos`. My request page (US-0062) shows the 2 photos, and tapping one opens it full size.
- **AC3** Given the request was posted but one photo upload fails (network drop), when the upload step ends, then the request stays posted. I see "Request posted, but 1 photo couldn't be uploaded. Open the request to try again.", and the request page shows only the photos that really arrived (never a broken image).
- **AC4** Given my request is Open and has fewer than 5 photos, when I open its page, then I see "Add photos" and can add photos up to 5 in total, the same way as in the form. On a request with 5 photos or one that is not Open, "Add photos" is not shown.

## Business rules
- Max 5 photos per job; private bucket `job-photos`; the API issues signed upload and download URLs (workflow.md section 1, Photos; section 4 `POST /jobs/{id}/photos/upload-url`).
- The app gets Storage access only through URLs from the API, never with its own Storage rights or a public URL (workflow.md section 1, Platform; section 2, last rule).
- A job is created first, then its photos are added (the upload URL is per job, workflow.md section 4).
- Who may get upload and download URLs, the limit, file type and size are enforced by the API: US-0064.

## UI notes
- New-request form (US-0058): section "Photos (optional)" between "Describe the problem" and "Address", helper "Up to 5 photos". Thumbnails in a row that wraps; each has "Remove photo" (accessibilityLabel "Remove photo 2 of 3"), 44×44 targets.
- While posting: button shows loading with "Uploading photos…" (e.g. "Uploading photo 2 of 3"). The form can't be sent twice meanwhile.
- Request page (US-0062): section "Photos" with thumbnails; tapping opens a full-size view with "Close" (Escape closes on web). "Add photos" on Open requests with fewer than 5. Each photo has an accessibilityLabel "Photo 1 of 2".
- Camera and library permission: on phones the system prompt appears only after the client taps "Add photos" / "Take photo"; if refused, "Allow access to your photos in Settings to add them." and the form still works without photos.
- Photo picking and uploading go behind `src/lib` (`*.native.ts` / `*.web.ts`) where platforms differ; strings in `src/i18n/en.ts`; `src/ui` components and `theme.ts` tokens only.

## Out of scope
- Removing or replacing a photo after it is uploaded; reordering; captions.
- Workers seeing photos (E05/E06).
- Editing photos (crop, rotate) in the app.
- Videos.

## Test notes
- Seeded users: Petar Stojanović +381600000204 and Mila Pavlović +381600000205 (post with photos); Ana Marković +381600000201 (her seeded request has no photos: add 1 to 5 from the request page, AC4); Ivana Nikolić +381600000203 (Done request: no "Add photos").
- Prerequisite (platform-dev, while delivering this story): the private bucket `job-photos` exists in local Supabase (`supabase/config.toml`) and in the shared test environment, and the API can issue signed upload URLs. Today the server-side Storage client only signs download URLs.
- Tests never call a real Supabase project (workflow.md section 1, Tests). App tests mock the API and the upload; the real upload is checked manually and in e2e against local Supabase.
- Edge cases: pick 7 photos at once (5 kept, message); remove one and add another; a large phone photo (12 MP); HEIC from an iPhone; a PNG screenshot; posting with photos while offline after the job call succeeds (AC3); reload the request page after an hour (photos still show, URLs renewed); dark mode; web drag-and-drop not required.

## Open questions
- none

## Decisions
- 2026-12-12 (Q5): JPEG, PNG, WebP and HEIC, at most 10 MB each, checked by the API and the bucket. The app shrinks photos to at most 2000 px on the long side before upload.

## Dependencies
- Depends on US-0058 (form and `POST /api/jobs`) and US-0062 (request page). Goes with US-0064 (rules for the same endpoint); deliver together or US-0064 right after.

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | n/a for API (app only) | pass: "AC1 form: pick 2 photos...", "AC1 picking 7 at once keeps the first 5..." |
| AC2 | pass (live end to end: upload-url, PUT, confirm, GET job, downloaded signed URL bytes identical) | pass (real Storage): "AC2 real flow: post with 2 photos...", "AC2 a large phone photo (4000x3000) is shrunk..." |
| AC3 | pass (BUG-0057 fixed, verified live 2026-12-19)| fail (intermittent, BUG-0066): "AC3 mocked: the upload-url call fails (5xx)..." failed in 2 of 3 repeats and in the first full run, passed in the last full run; "one Storage upload fails" and "confirm call fails" pass |
| AC4 | pass (upload-url while Open and below 5; refused at 5 or not Open) | fail (BUG-0063): "AC4 an Open request with fewer than 5 photos: Add photos tops up to 5..." (limit message missing on the request page); "not Open has no Add photos", progress and keyboard tests pass |

## Dev notes
