---
name: e04-photo-flow-and-live-probe-notes
description: How to exercise the real Supabase Storage photo flow, a config-aware cleanup probe, and E04 weak spots
metadata:
  type: feedback
---

- Real photo flow works with curl: upload-url -> PUT uploadUrl with Content-Type -> confirm path -> GET /jobs/{id} -> download signed URL. Storage checks declared mime and 10 MiB itself; it never checks bytes (BUG-0061). Signing a missing object makes GET /jobs/{id} 500 (BUG-0057).
- Cleanup/inspect the live dev DB and Storage without secrets: temporary xunit probe using `WebApplicationFactory<Program>` with env Development and Seed__Enabled=false (reads Local config itself), scoped by phone to seeded and 301-303 users; delete it afterwards. Storage object listing via service key from IOptions<SupabaseOptions>, never printed.
- The dev DB has ~118 junk jobs, so the seeded sample jobs (Ana, Milan, Ivana) do NOT exist; seed only runs when no job exists. Use fake-storage factory tests for rating_pending and bids.
- Tooling: the Write/Edit tools turn `\uXXXX` in C# source into raw characters (U+2028 breaks the compiler); use `(char)0x2028` or int InlineData instead. sed also eats backslash-u.
- Weak spots found: invisible Lo letters (U+3164, U+2800) pass text rules; messages from min==1 fields talk about length; POST answers use unrounded timestamps; BUGFIX_Bug0018 seed-lock test flaked once under a full run.
