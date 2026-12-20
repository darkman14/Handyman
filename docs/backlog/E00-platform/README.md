---
id: E00
title: Platform and developer tooling
slice: none (cross-cutting; not a build slice in workflow.md section 7)
status: draft
---

## Goal
Developers and the AI team spend their time on slice work, not on a stuck port, a stale API build, a missing storage bucket or a missing Playwright browser. Technical stories that serve every slice live here; their owner is `platform-dev`.

## Success measure
- No delivery round (`/deliver`, `/qa`) is lost to a local-environment problem that the tooling detects (port taken, stale API, Supabase down, bucket missing, browser missing).
- A new developer gets from "Supabase started" to "API answering on 5080" with one command.

## Features
- F00.1 Local environment check and start-up

## Decisions
- 2026-12-18: E00 stories are pure technical help; they are not split for size, so the ~5-AC limit does not apply. US-0065 stays one story.

## Out of scope
- CI and the shared test environment (workflow.md section 6, Step 5).
- Production and hosted Supabase setup (slice 11).
