---
name: docker-in-wsl-for-tests
description: On this machine Docker runs inside WSL Ubuntu (DOCKER_HOST=tcp://localhost:2375) and is stopped by default; Testcontainers tests fail with DockerUnavailable until it is started
metadata:
  type: project
---

Start it with a background command that keeps WSL alive: `wsl -d Ubuntu -u root -- bash -c "service docker start; exec sleep 7200"` (run_in_background), then poll `docker info` until "Server Version" shows. A one-shot `wsl ... service docker start` stops again when the command exits.

**Why:** a full `dotnet test` otherwise fails ~970 tests in 1 ms each with DockerUnavailableException.
**How to apply:** if many tests fail instantly with Docker errors, start docker as above before concluding anything. Use `-c Release` while the API on 5080 locks Debug.

**Second failure mode (2026-12-23):** docker info works but `docker run` fails with "write /var/lib/containerd/io.containerd.metadata.v1.bolt/meta.db: read-only file system" (WSL fs remounted read-only). Tests then fail ~1230 instantly. Fix needs a dockerd/WSL restart (which also hits the Supabase containers), so ask the caller instead of doing it.
