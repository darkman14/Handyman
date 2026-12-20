---
name: env-dev-scripts
description: dev-port/dev-doctor/dev-up are node (scripts/lib) behind .sh/.ps1 wrappers; Windows quirks found while building them
metadata:
  type: project
---

Logic lives in `scripts/lib/*.mjs`; wrappers only forward args and pass `--tty` (node can't detect a terminal in Git Bash mintty). Tests: `node --test scripts/tests/dev-scripts.test.mjs` (needs the file path, a directory fails on Node 25).

- Docker here works from Git Bash only because DOCKER_HOST=tcp://localhost:2375 is set; WSL route needs WSL_USER in .env.dev.local.
- `.env.dev.local` is sourced by bash in dev-env.sh: values with spaces must be quoted.
- API port 5080 is hard-coded in Program.cs for Development, so dev-up cannot be tested on another port; the tech lead's Release API usually holds it.
- Python heredoc edits: `\1` in a non-raw string becomes chr(1); avoid for regex backreferences.
