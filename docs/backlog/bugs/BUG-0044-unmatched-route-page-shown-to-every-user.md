---
id: BUG-0044
title: Unknown URL such as /jobs/123 shows the Expo "Unmatched Route" page with a Sitemap link, to signed-out, signed-in and no-profile users
story: US-0021
criterion: AC2
severity: low
status: fixed
found-by: qa-app
---

## Steps to reproduce
1. Web, signed out, open `/jobs/123`; also signed in as Ana, and as +381600000301 (no profile).

## Expected
The auth gate treats it like any protected path: signed out goes to sign-in, no-profile user goes to onboarding (US-0021 AC2: "any other signed-in screen"). No framework page.

## Actual
"Unmatched Route / Page could not be found." with the URL and a "Sitemap" link (`/_sitemap`) for all three. No protected content leaks (the route does not exist), so low. Probably pre-existing; the gate does not run for not-found.

## Evidence
- Failing test: none (removed from the spec after exploration).
- Verified 2026-12-08 (clean export): `us-0021` tests 'AC2 unknown URL /jobs/123' signed out / client / no-profile and '/_sitemap is not served' pass.

## Suggested fix (optional)
Add `app/+not-found.tsx` that redirects to `/home` (the gate then routes by session and profile), and check that `/_sitemap` is not exposed in the production export.
