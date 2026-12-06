---
name: web-e2e-gotchas
description: Recurring traps when writing Playwright e2e for the Handyman web app (shared DB numbers, mounted-but-hidden screens, aria gaps, mocking)
metadata:
  type: project
---

- Local test numbers +381600000301..303 are shared with qa-api (it creates/deletes profiles on them at the same time) and with us-0021 e2e (assumes no profile). Check `app.users` for them before running; run E03 specs with `--workers=1`; each spec file owns one number and deletes its profile in afterEach.
- `docker exec` prints nothing on this machine (DOCKER_HOST tcp). Use `npx supabase db query "<one statement>"` from the repo root (one statement only; use data-modifying CTEs). Helper: `frontend/e2e/e03-helpers.ts` (`sql`, `deleteProfile`, `setApproved`, `profileRow`).
- The dev DB holds ~120 stray top-level "neighborhood" areas and ~90 "Ivana" users left by backend tests: `GET /api/areas` (no parent) is not a clean city list. Specs filter with `cleanCities(page)`.
- Earlier screens stay mounted (display none) in the Expo stack: `getByText` can hit two elements; filter `{ visible: true }`.
- Mocking `PUT /api/me` is not enough: the app invalidates and refetches `GET /api/me` after a save and the real API 404s the mocked profile (bounce to onboarding). `watchPut` + `fulfillMe` also answer the GET.
- Web gaps worth re-checking on new UI: react-native-web does not render `accessibilityState` (no aria-checked/aria-expanded), Space does not activate Pressable role=checkbox, Modal ignores Escape, `editable=false` renders `readonly` not `disabled`.
- Mocked e2e can hide client/API contract mismatches (BUG-0048: app omitted `name`, API required it). Always keep at least one real (unmocked) save per write endpoint.
- Do not heredoc long TS/Python with mixed quotes through Bash (parse errors); use the Write tool.
