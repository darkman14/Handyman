---
name: e05-env-and-tooling-notes
description: Local-config traps for API tests and live probes (issuer in appsettings.Local.json), bash tool unicode quirks, E05 weak spots
metadata:
  type: feedback
---

- appsettings.Local.json can set `Supabase:Issuer` (BUG-0019 fix). Then `ApiFactory` tokens get 401 (BUG-0071; I added `["Supabase:Issuer"] = ""` there) and the running API on 5080 may 401 real dev tokens. Workaround for live probes: run a second copy of the Debug build on another port: `ASPNETCORE_ENVIRONMENT=Development Seed__Enabled=false Supabase__Url=http://127.0.0.1:54321 Supabase__Issuer=http://127.0.0.1:54321/auth/v1 dotnet bin/Debug/net10.0/Handyman.Api.dll --urls http://127.0.0.1:5081` (Kestrel endpoint in config forces 5080 otherwise). Kill only that PID afterwards.
- The Bash tool turns `\uXXXX` typed in commands into raw characters and curl.exe then sends `?`; invisible-character checks live must use files made by printf, or xunit with `char.ConvertFromUtf32`. Never infer a validation hole from `?` in a live answer.
- Never run `python -` or `taskkill /IM python.exe` here (python is the Store stub; I killed a python.exe by name once, unchecked). Use sed/awk, kill by exact PID of a process I started.
- Dev DB has no seeded sample jobs/bids (Milan job, Jelena/Nikola bids absent); seeded-state ACs are tested with own data. Another agent (qa-app) posts "QA e05" jobs concurrently; prefix my live data with "QAAPI" and delete via a temporary WebApplicationFactory probe (Development env, Seed__Enabled=false).
- E05 weak spots: all list cursors share one format (BUG-0069); bid window under 1 microsecond hits the DB check constraint, 500 (BUG-0070); createBid reads job status without a lock, so a bid racing a cancel/hire is theoretically possible (revisit in E06).
