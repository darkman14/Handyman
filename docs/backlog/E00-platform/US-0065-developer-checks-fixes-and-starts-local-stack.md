---
id: US-0065
title: Developer checks, fixes and starts the local stack with one set of scripts
epic: E00
feature: F00.1
status: done
owner: platform-dev
---

## Story
As a developer (human or AI agent) running Handyman locally, I want one set of scripts that tells me who holds a port, checks the whole local stack, fixes the safe problems on request and starts the API from a fresh build, so that I stop losing runs to stale processes, a stopped Supabase, a missing bucket or a missing Playwright browser.

Proposed script names (negotiable; platform-dev may rename, then update this story):

| Script | Purpose |
| --- | --- |
| `scripts/dev-port.ps1` / `.sh <port>` | Who owns a port; stop it after confirmation |
| `scripts/dev-doctor.ps1` / `.sh` | Check the local stack; `--fix` for safe fixes; `--restart-supabase` to allow a restart |
| `scripts/dev-up.ps1` / `.sh` | Port check, fresh build, start the API, wait until it answers |

Both variants of each script, same flags, same messages, same exit codes. They reuse the conventions of `dev-env` and `dev-token`: run from any folder (resolve the repo root), read `DOCKER_IP` / `LAN_IP` from `.env.dev.local` with the environment as fallback, `localhost` only as the last default.

## Acceptance criteria

Port owner (`dev-port`)

- **AC1** Given nothing listens on 5080, when I run `dev-port 5080`, then it prints that port 5080 is free and exits 0, and stops nothing.
- **AC2** Given a dummy listener on 5080 (for example `npx http-server -p 5080` or `python -m http.server 5080`), when I run `dev-port 5080` in PowerShell and again in Git Bash, then both name the owning process: PID, process name, full command line or executable path, and start time; and ask "Stop process <pid> (<name>)? [y/N]".
- **AC3** Given the prompt from AC2, when I answer `n` or just press Enter, then the listener keeps running (a request to 5080 still answers) and the script exits non-zero; when I answer `y`, then the process is stopped, the script re-checks and prints that port 5080 is free, and exits 0. Same for 8081.
- **AC4** Given a listener on 5080 and no interactive terminal (stdin redirected, as when an agent runs it), when I run `dev-port 5080` without `--yes`, then it prints the owner, stops nothing and exits non-zero; with `--yes` it stops the process without asking and exits 0 once the port is free. If the process can't be stopped (for example it belongs to another user or needs elevation), it says so and exits non-zero.

Stack check (`dev-doctor`)

- **AC5** Given Supabase, the API on 5080 (built from the current code) and Playwright Chromium are all in place, when I run `dev-doctor`, then it prints one line per check, each `OK`, `WARN` or `FAIL`, in this order: Docker reachable (directly or through WSL), Supabase Auth health, Supabase REST health, Supabase Storage health, Postgres on `DOCKER_IP`:54322 reachable, bucket `job-photos` exists, API on 5080 answers `/health`, API build is current, Playwright Chromium installed for the `@playwright/test` version in `frontend/package-lock.json`; and exits 0.
- **AC6** Given Docker runs in WSL and a plain `docker` call from Git Bash returns nothing, when I run `dev-doctor` from Git Bash, then the Docker check still passes by going through `wsl -u <user> -- docker ...` (the WSL user comes from `.env.dev.local`, documented in `.env.dev.local.example`), and the line says which route it used. Given neither route reaches Docker, then the line is `FAIL` with the next step to try, and the Supabase checks are reported as skipped, not as separate failures.
- **AC7** Given Supabase is stopped (`npx supabase stop`), when I run `dev-doctor`, then Auth, REST, Storage and Postgres are `FAIL`, it prints the exact commands to run (`npx supabase start`, and `npx supabase stop` first when the stack is half up), it does not start or restart Supabase, and it exits non-zero. Given the same state, when I run `dev-doctor --fix --restart-supabase`, then it runs those commands itself and re-checks.
- **AC8** Given the API is not running, then the API line is `FAIL` ("nothing answers on 5080") and names `dev-up` as the fix. Given the API on 5080 was started before the newest API build output (I start the API, then change backend code and run `dotnet build backend`), then the build line is `WARN` and shows the process start time and the newest build time. Given a non-API process holds 5080 (the dummy listener from AC2), then the line says the port is held by something that is not the Handyman API and names the process.
- **AC9** Given the `job-photos` bucket does not exist (deleted in Studio), when I run `dev-doctor`, then that line is `FAIL` and suggests `--fix`. When I run `dev-doctor --fix`, then it creates the bucket through the Storage API with the service-role key (private, 10 MiB limit, JPEG, PNG, WebP, HEIC/HEIF as in runlocal.md "Storage bucket job-photos"), the line becomes `OK`, and Studio shows the bucket as not public. Running `--fix` again reports the bucket as already there (a `409` from the Storage API counts as success) and exits 0.
- **AC10** Given the Chromium build for the installed `@playwright/test` version is missing (delete it from the Playwright browsers folder), when I run `dev-doctor`, then that line is `FAIL` and shows the exact command `cd frontend && npx playwright install chromium`; with `--fix` it runs that command and the line becomes `OK`. Without `--fix` nothing is installed.
- **AC11** Given any run of `dev-doctor` (with or without `--fix`, passing or failing, in either shell), then the console output contains neither the service-role key, the anon key nor the Postgres password (check by searching the captured output for the values shown by `npx supabase status`), and none of the scripts opens `docs/local-credentials.md` or `appsettings.Local.json` (the service key is taken from `npx supabase status -o env` in memory, as `dev-env` does).

Retries (`dev-doctor`)

- **AC12** Given a check that depends on something answering (Docker, Supabase Auth, REST, Storage, Postgres, bucket lookup, API `/health`) and that thing never answers (Supabase stopped), when I run `dev-doctor`, then that check is tried 5 times with a 2 s pause between tries before it is reported `FAIL`, and the line says "failed after 5 tries". The number of tries and the pause can be changed with options (proposed `--tries <n>` and `--retry-delay <seconds>`, both variants), and a run with `--tries 1` reports at once.
- **AC13** Given Supabase is starting and Storage answers only from the third try (run `npx supabase start` and `dev-doctor` right after, or stop the Storage container and start it again during the run), when I run `dev-doctor`, then the Storage line is `OK` with the note "passed after 3 tries", and it counts as passed in the summary and the exit code.
- **AC14** Given a check whose result cannot change by waiting (Chromium missing for the installed `@playwright/test` version, bucket lookup that answered "not found", API build older than the newest build output, a non-API process on 5080, `.env.dev.local` setting missing), when I run `dev-doctor`, then that check is reported at once on the first try, with no retries and no "tries" note.
- **AC15** Given the retries are over, then the exit code is 0 when every line is `OK`, `WARN` or `SKIP` (warnings do not fail the run), and non-zero when at least one required check is still `FAIL`. The summary line shows the counts and how many checks needed retries.

Start the API (`dev-up`)

- **AC16** Given 5080 is free and Supabase is up, when I run `dev-up`, then it builds the API (Release by default, `--debug` for Debug), starts it in the background with the same environment and URLs as `dotnet run --project backend/src/Handyman.Api` in runlocal.md section 3 (Development, port 5080, reachable on `LAN_IP` when set), waits until `/health` returns 200, then prints the URL, the PID, the build configuration and where the log goes, and exits 0. `dev-doctor` run right after shows the API and build lines as `OK`.
- **AC17** Given 5080 is taken, when I run `dev-up`, then it runs the AC2 to AC4 port check first and does not build or start anything unless the port is freed. Given the build fails, then it prints the build errors, starts nothing and exits non-zero. Given the API does not answer `/health` within the timeout (stop Supabase to provoke it), then it prints the last lines of the API log, stops the process it started and exits non-zero.

Docs

- **AC18** Given the scripts are merged, then `docs/runlocal.md` documents them (including the retry options) (section 6 "Daily commands" rows and section 9 "Troubleshooting" rows for "port already in use", "API runs an old build", "bucket missing", "Playwright browser missing"), and `.env.dev.local.example` documents any new setting such as the WSL user.

## Business rules
- Never read or print `docs/local-credentials.md`, `appsettings.Local.json` or any secret (CLAUDE.md, Hard rules).
- Never assume `localhost` for Postgres or Supabase; use `DOCKER_IP` from `.env.dev.local` (CLAUDE.md, Environment; runlocal.md section 1a).
- A process is stopped only after an explicit yes (prompt answer or `--yes`); Supabase is restarted only with `--restart-supabase`.
- The `job-photos` bucket is private with the limits in runlocal.md; the fix must create exactly that, never a public bucket.

## UI notes
- Console only. One line per check: status word first (`OK`, `WARN`, `FAIL`, `SKIP`), then the check name, then a short reason. Every `FAIL` or `WARN` line ends with the exact next command to run.
- A check that passed on a retry ends with "(passed after N tries)"; a check that failed after retries ends with "(failed after N tries)".
- Last line: a summary ("9 OK, 0 WARN, 0 FAIL, 1 needed retries") and the exit code meaning (0 when nothing is `FAIL`, warnings included; non-zero when a required check still fails after its tries).
- No colour-only meaning: the status word is always printed.

## Proposed CLAUDE.md lines (for the human to apply; this story does not edit CLAUDE.md)

Commands table, new rows:

```
| Check the local stack (Docker/WSL, Supabase, bucket, API build, Playwright) | `./scripts/dev-doctor.sh` (PowerShell: `./scripts/dev-doctor.ps1`); `--fix` for safe fixes |
| Who owns a port, stop it after confirmation | `./scripts/dev-port.sh 5080` |
| Start the API from a fresh build and wait until it answers | `./scripts/dev-up.sh` |
```

Environment section, new lines:

```
- Before /deliver integration, /qa or `npm run e2e`, and after any "connection refused", 401-for-everything or stale-API symptom, run `scripts/dev-doctor` first and act on its FAIL lines before anything else.
- Never start the API or the web server on a taken port. Run `scripts/dev-port <port>`, report the owner to the main session, and pass `--yes` only when the human agreed or the owner is a Handyman API/web process this session started.
- Start the API with `scripts/dev-up`, not `dotnet run`, so the build is fresh and the port is checked.
- `dev-doctor --fix` is safe to run without asking (bucket, Playwright browser). Never pass `--restart-supabase` unless the human asked for it.
- On Windows, `docker exec` from Git Bash prints nothing; use `wsl -u <user> -- docker ...` or rely on `dev-doctor`.
```

## Out of scope
- Starting or stopping the web app on 8081 (Playwright starts its own server); `dev-port 8081` covers freeing it.
- Starting Supabase from `dev-up`.
- Resetting the database (runlocal.md section 7).
- CI, the shared test environment and hosted Supabase buckets.
- Any change to the API itself (for example a version field on `/health`); fallback only, see Decisions Q2.
- Editing `CLAUDE.md` (the human applies the proposal above).

## Test notes
- Run every AC in Windows PowerShell 5.1 and Git Bash; AC6 needs a machine where Docker runs in WSL or on `DOCKER_IP`.
- Dummy listeners: `npx http-server -p 5080`, `python -m http.server 5080`; for 8081, `cd frontend && npm run web`.
- Seeded user for an authenticated smoke call if the build check uses one: Ana Marković +381600000201 via `scripts/dev-token`.
- Edge cases: two processes on the same port (IPv4 and IPv6 listeners); a port held by a process of another user or an elevated one (AC4 failure path); `.env.dev.local` missing (falls back like `dev-env`); Supabase half up (Auth OK, Storage down); a bucket that exists but is public (should be `WARN`, not silently fixed); `dev-up` run twice in a row (second run finds its own API on 5080 and asks before stopping it); paths with spaces in the repo root; no `frontend/node_modules` (Playwright check says so instead of crashing).
- Secret check: capture output of every script run (`> out.txt 2>&1`) and search it for the key values from `npx supabase status`.

## Decisions
Decided by the human on 2026-12-18:
- **Q1 One story, not split.** This is pure technical help, so it stays one story with as many ACs as it needs. The ~5-AC limit does not apply to it.
- **Q2 Is the API build current?** Compare the API process start time with the newest file in the API build output (AC8); no API change. A version or build-time field on `/health` is only a fallback if that proves unreliable.
- **Q3 May agents pass `--yes` to `dev-port`?** Only when the owner is a Handyman API or web process from this repo (dotnet/node started from this repo), or when the human said yes. Otherwise they report the owner and ask (wording in the CLAUDE.md proposal).
- **Q4 Warnings and retries.** Each check that depends on something answering is tried up to 5 times, with a configurable pause (default 2 s), before it is reported `FAIL` or `WARN`. A check that passes on a retry is reported as passed with "passed after N tries". Checks that cannot succeed by waiting fail at once. Exit 0 with warnings, non-zero only when a required check still fails after its tries (AC12 to AC15).

## Open questions
- none

## API contract
<Not applicable: no API change (Q2 decided).>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | PASS dev: Git Bash, PS 5.1, node test | |
| AC2 | PASS dev: Git Bash, PS 5.1 (python http.server), node test; owner PID/name/command/start + prompt text | |
| AC3 | PASS dev: `n` and Enter keep it (curl still 200), `y` stops, exit 0 (node test with --tty and piped answers; a real keyboard prompt was not driven) | |
| AC4 | PASS dev: no tty refuses (exit 1), `--yes` stops (exit 0), both shells; the access-denied path is untested (no second user available) | |
| AC5 | PASS dev: 9 lines in the specified order, exit 0, both shells | |
| AC6 | PASS dev: `DOCKER_HOST` unset + `WSL_USER=root` gives `reachable through WSL as user root`; without WSL_USER: FAIL with next step and Supabase lines SKIP | |
| AC7 | PARTIAL dev: Supabase down simulated with `DOCKER_IP=127.0.0.2` (4 FAIL, bucket SKIP, prints `npx supabase start`, restarts nothing, exit 1). Real `supabase stop` and `--fix --restart-supabase` not run (forbidden); half-up wording (`stop` then `start`) untested | |
| AC8 | PASS dev: nothing on port gives FAIL naming dev-up; non-API listener gives FAIL naming process and PID (node test, port overridden by env DEV_API_PORT). Stale build WARN not provoked (needs a rebuild next to the running API); the comparison ran as OK against the live Release API | |
| AC9 | PASS dev: tested with a throw-away bucket via env DEV_BUCKET=doctor-test (FAIL, `--fix` creates it private 10485760 bytes + 5 MIME types verified through the API, second `--fix` says already there); bucket deleted afterwards. `job-photos` itself untouched. Studio view not looked at | |
| AC10 | PASS dev: PLAYWRIGHT_BROWSERS_PATH pointed at an empty folder: FAIL with exact command, nothing installed without `--fix`; with `--fix` it ran the install and the line became OK. The real browser folder was not touched | |
| AC11 | PASS dev: 6 doctor runs (ok/fix/fail variants) captured, none contains the anon key, service key or JWT secret; scripts never reference local-credentials.md or appsettings.Local.json | |
| AC12 | PASS dev: 5 tries with 2000 ms pauses (node test, fake endpoint); real run with unreachable Supabase prints `(failed after N tries)`; `--tries 1` reports at once | |
| AC13 | PASS dev: node test, fake endpoint answers from try 3 gives OK `(passed after 3 tries)`, counted. Not provoked on real Storage | |
| AC14 | PASS dev: Chromium missing, bucket not found, non-API on port: no retries, no tries note. Not-retried `.env.dev.local` setting: missing WSL_USER is retried like the rest (see Dev notes) | |
| AC15 | PASS dev: warnings exit 0, FAIL exits 1; summary shows counts and needed retries | |
| AC16 | NOT VERIFIED dev: 5080 is held by the tech lead's Release API, and the API port is fixed by Program.cs (Development). Build/start/wait code is untested end to end | |
| AC17 | PARTIAL dev: port taken, non-interactive: prints the owner, builds and starts nothing, exit 1 (both shells). Build-failure and health-timeout paths untested | |
| AC18 | PASS dev: runlocal.md section 6 (4 rows) and section 9 (6 rows), `.env.dev.local.example` (WSL_USER, SUPABASE_CMD) | |

## Dev notes
Implemented by platform-dev. Logic is in node (`scripts/lib/dev-common.mjs`, `dev-port.mjs`, `dev-doctor.mjs`, `dev-up.mjs`); each `scripts/dev-port|dev-doctor|dev-up` `.sh` and `.ps1` is a thin wrapper, so messages, flags and exit codes are identical by construction. Node is already needed by `dev-token`. Exit codes: 0 ok, 1 failed or not stopped, 2 usage.
- Names kept as proposed. New optional settings in `.env.dev.local`: `WSL_USER` (AC6) and `SUPABASE_CMD` (the command printed and run for start/stop when `npx supabase` cannot work from this shell; Docker in WSL needs it).
- Wrappers pass `--tty` when a person is at the keyboard (`[ -t 0 ]` / `[Console]::IsInputRedirected`) because node cannot detect a terminal in Git Bash (mintty).
- Build-current check (Q2): the API process start time vs `Handyman.Api.dll` mtime in the bin folder of the configuration the process runs from (taken from its command line). A 200 on `/health` counts as the API only when the body has `"status":"ok"`.
- Playwright: the revision comes from `frontend/node_modules/playwright-core/browsers.json`; it checks `chromium-<rev>` and `chromium_headless_shell-<rev>` (`INSTALLATION_COMPLETE`) in the browsers folder (honours `PLAYWRIGHT_BROWSERS_PATH`).
- Deviation: a missing `WSL_USER` is not a separate "report at once" case; the Docker line is retried and its next step mentions the setting.
- `dev-up` starts `dotnet bin/<config>/<tfm>/Handyman.Api.dll` from the API folder (same content root as `dotnet run`, so `appsettings.Local.json` is found), Development; the API binds `0.0.0.0:5080` itself. Log: `backend/src/Handyman.Api/bin/dev-api.log`.
- Test-only env overrides: `DEV_API_PORT`, `DEV_BUCKET`, `DEV_ENV_FILE` (doctor/config). Tests: `node --test scripts/tests/dev-scripts.test.mjs` (10 tests, pass; about 2 minutes because each port lookup starts PowerShell on Windows).
- The Linux/macOS branch of the port lookup (`lsof`, `ss`, `ps`) was written but not run (Windows machine only).

- 2026-12-20 (tech lead): AC1-AC6, AC8-AC15, AC18 verified by platform-dev; `dev-doctor` and `dev-up` run by the human on the real stack, both fine (AC5, AC16). Not verified live: AC7 `--fix --restart-supabase` and half-up wording, AC8 stale-build WARN, AC4 access-denied path, AC17 build-failure and health-timeout paths, Linux/macOS code. Accepted by the human.
