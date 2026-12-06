---
name: live-api-checks-and-profile-weak-spots
description: How to probe the live local API and DB safely, and recurring weak spots in PUT /api/me style endpoints
metadata:
  type: feedback
---

- dev-token.sh works now (OTP 123456) for seeded and 301-303 numbers. Local dev DB: Npgsql at localhost:54322 (from `npx supabase status` DB_URL); a temporary xunit probe class reading SQL from the scratchpad works with `dotnet test -p:BuildProjectReferences=false --filter`. Delete the probe afterwards. No psql/pg/node-pg available.
- Local dev DB is polluted with junk reference rows (trades 1..28, 998, 999, 1130 and orphan neighborhoods without parent, e.g. id 125); real seed ids: trades 1045-1050, city 103, municipalities 104-106, neighborhoods 107-122. "Unknown id" checks must use 99999, not 999.
- Seeded Petar +381600000204 is NOT blocked in the seed although stories say so; set blocked_at by SQL on a 30x test number instead.
- Weak spots seen: strings with NUL (\u0000) reach Postgres and give 500 (BUG-0046); invisible/zero-width characters pass length rules (BUG-0047); wrong JSON types give generic 400 without an errors map. Always try NUL, ZWSP, emoji and huge arrays/bodies on every text field.
- Restore seeded data by SQL: exact approved_at is kept in the baseline (text with microseconds); snapshot before touching.
