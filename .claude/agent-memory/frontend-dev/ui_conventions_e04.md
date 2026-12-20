---
name: ui-conventions-e04
description: Frontend conventions settled during E04 (RNTL v14 async API, photo picking split, test helpers, post-action banners)
metadata:
  type: project
---

- RNTL v14: `render`, `fireEvent` and `rerender` are async. Always `await` them, including double-press tests; an unawaited `fireEvent.press` silently poisons later tests in the file.
- Dates and numbers use the device locale (this dev machine is sr-Latn), so tests compute expected text with `formatDate`/`formatMoney`/`arrivalLabel` from `features/requests/requestUtils`, never hard-coded "Dec".
- One-shot banners after an action use route params (`/home?posted=1&failed=n`), then `router.setParams` clears them (same as profile `saved=1`). Tests that render HomeScreen must mock `useLocalSearchParams` and `setParams`.
- A client home also calls `GET /api/jobs/mine`, so tests that count `/api/me` calls use a worker `me`.
- Photos: `src/lib/pickPhotos.{d.ts,native.ts,web.ts}` + shared `shrinkPhoto.ts` (expo-image-manipulator, 2000 px, JPEG). Upload is the same on every platform (`features/requests/uploadPhotos.ts`: upload-url, raw PUT with Content-Type, confirm).
- Shared E04 test helpers: `features/requests/testSupport.tsx` (installFetch, job/bid factories, renderWithProviders; sets RNTL asyncUtilTimeout 5 s).
- New ui pieces: Radio, Photo, PhotoViewer, Card `onPress`, Screen `onRefresh`, TextField `inputRef`, `layout.thumbnail`.
