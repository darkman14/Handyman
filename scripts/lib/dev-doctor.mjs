// dev-doctor [--fix] [--restart-supabase] [--tries n] [--retry-delay seconds]
// Checks the local stack. Exit 0 when no check is FAIL (warnings allowed), 1 when a required check fails, 2 usage.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import {
  existsSync, formatLine, http, isWin, join, out, parseArgs, portOwners, readConfig, resetSupabaseEnv, root, run, runLine,
  summarize, supabaseEnv, tcpOpen, withRetry, fmtStart,
} from "./dev-common.mjs";

const a = parseArgs(process.argv.slice(2), { flags: ["fix", "restart-supabase"], values: ["tries", "retry-delay"] });
const tries = a.tries === undefined ? 5 : Number(a.tries);
const delay = a["retry-delay"] === undefined ? 2 : Number(a["retry-delay"]);
if (a.error || a._.length || !Number.isInteger(tries) || tries < 1 || !(delay >= 0)) {
  out(a.error ?? "Usage: dev-doctor [--fix] [--restart-supabase] [--tries <n>] [--retry-delay <seconds>]");
  process.exit(2);
}
const opts = { tries, delayMs: delay * 1000 };
const cfg = readConfig();
const base = `http://${cfg.dockerIp}:54321`;
const BUCKET = process.env.DEV_BUCKET || "job-photos"; // env override exists for the tests only
const results = [];
const names = {};

async function check(name, fn) {
  const r = await withRetry(fn, opts);
  if (r.status === "FAIL" && !r.next && supaNames.slice(0, 4).includes(name)) r.next = startCmd;
  results.push(r);
  names[name] = r;
  out(formatLine(name, r));
  return r;
}
const skip = (name, why) => { const r = { status: "SKIP", note: why, tries: 1 }; results.push(r); names[name] = r; out(formatLine(name, r)); return r; };

const stopCmd = `${cfg.supabaseCmd} stop`;
const startCmd = `${cfg.supabaseCmd} start`;
const bucketBody = JSON.stringify({
  id: BUCKET, name: BUCKET, public: false, file_size_limit: 10485760,
  allowed_mime_types: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"],
});

// ---- 1. Docker ----
async function dockerCheck() {
  const d = await run("docker", ["info", "--format", "{{.ServerVersion}}"], { timeout: 15000 });
  if (d.code === 0 && d.stdout.trim()) return { status: "OK", note: `reachable directly (docker ${d.stdout.trim()})` };
  if (isWin && cfg.wslUser) {
    const w = await run("wsl", ["-u", cfg.wslUser, "--", "docker", "info", "--format", "{{.ServerVersion}}"], { timeout: 30000 });
    if (w.code === 0 && w.stdout.trim()) return { status: "OK", note: `reachable through WSL as user ${cfg.wslUser} (docker ${w.stdout.trim()})` };
  }
  const hint = isWin && !cfg.wslUser
    ? "if Docker runs in WSL set WSL_USER in .env.dev.local (see .env.dev.local.example), else start Docker"
    : isWin ? "start Docker in WSL (wsl -u " + cfg.wslUser + " -- sudo service docker start) or Docker Desktop, then run dev-doctor again"
      : "start Docker, then run dev-doctor again";
  return { status: "FAIL", note: "Docker is not reachable", next: hint };
}
const docker = await check("Docker reachable", dockerCheck);

const supaNames = ["Supabase Auth health", "Supabase REST health", "Supabase Storage health", "Postgres reachable", `Storage bucket ${BUCKET}`];
async function supabaseChecks() {
  if (docker.status === "FAIL") { for (const n of supaNames) skip(n, "skipped, Docker is not reachable"); return; }

  await check(supaNames[0], async () => {
    const r = await http(`${base}/auth/v1/health`);
    return r.status === 200 ? { status: "OK", note: `${base}/auth/v1/health answers 200` }
      : { status: "FAIL", note: `no healthy answer from ${base}/auth/v1/health (${r.status ?? r.error})` };
  });
  await check(supaNames[1], async () => {
    const env = await supabaseEnv(cfg);
    const r = await http(`${base}/rest/v1/`, { headers: env ? { apikey: env.anon } : {} });
    return r.status === 200 ? { status: "OK", note: `${base}/rest/v1/ answers 200` }
      : { status: "FAIL", note: `no healthy answer from ${base}/rest/v1/ (${r.status ?? r.error})` };
  });
  await check(supaNames[2], async () => {
    const r = await http(`${base}/storage/v1/status`);
    return r.status === 200 ? { status: "OK", note: `${base}/storage/v1/status answers 200` }
      : { status: "FAIL", note: `no healthy answer from ${base}/storage/v1/status (${r.status ?? r.error})` };
  });
  await check(supaNames[3], async () => {
    const ok = await tcpOpen(cfg.dockerIp, 54322);
    return ok ? { status: "OK", note: `${cfg.dockerIp}:54322 accepts connections` }
      : { status: "FAIL", note: `${cfg.dockerIp}:54322 does not accept connections` };
  });

  if (names[supaNames[2]].status !== "OK") { skip(supaNames[4], "skipped, Storage is not healthy"); return; }
  await check(supaNames[4], async () => {
    const env = await supabaseEnv(cfg);
    if (!env?.service) return { status: "FAIL", note: "could not read the service key from `supabase status -o env`", next: `${cfg.supabaseCmd} status` };
    const h = { apikey: env.service, Authorization: `Bearer ${env.service}` };
    const r = await http(`${base}/storage/v1/bucket/${BUCKET}`, { headers: h });
    if (r.status === 200) {
      let pub = false; try { pub = JSON.parse(r.text).public === true; } catch { /* ignore */ }
      return pub ? { status: "WARN", note: "bucket exists but is PUBLIC, it must be private", next: "set it to not public in Studio (http://localhost:54323, Storage)" }
        : { status: "OK", note: a.fix ? "bucket already there and is private" : "bucket exists and is private" };
    }
    if (r.status === 400 || r.status === 404) {
      if (!a.fix) return { status: "FAIL", retry: false, note: "bucket does not exist", next: "scripts/dev-doctor --fix" };
      const c = await http(`${base}/storage/v1/bucket`, { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: bucketBody });
      if (c.status === 200 || c.status === 409) return { status: "OK", retry: false, note: c.status === 409 ? "bucket already there" : "bucket created (private, 10 MiB, JPEG/PNG/WebP/HEIC/HEIF)" };
      return { status: "FAIL", note: `creating the bucket failed (${c.status ?? c.error})` };
    }
    return { status: "FAIL", note: `bucket lookup failed (${r.status ?? r.error})` };
  });
}
await supabaseChecks();

// Supabase not healthy: print the commands, or run them with --fix --restart-supabase.
const supaBad = supaNames.slice(0, 4).filter((n) => names[n]?.status === "FAIL");
if (supaBad.length) {
  const half = supaBad.length < 4;
  const cmds = half ? [stopCmd, startCmd] : [startCmd];
  if (a.fix && a["restart-supabase"]) {
    out(`Restarting Supabase: ${cmds.join(" ; ")}`);
    for (const c of cmds) {
      const r = await runLine(c, { cwd: root, timeout: 600000 });
      if (r.code !== 0) out(`  "${c}" exited with code ${r.code}`);
    }
    resetSupabaseEnv();
    results.length = 0;
    out("Re-checking:");
    await check("Docker reachable", dockerCheck);
    await supabaseChecks();
  } else {
    out(`Supabase is not healthy. Run: ${cmds.join(" , then ")}  (dev-doctor never restarts it without --fix --restart-supabase)`);
  }
}

// ---- API ----
const apiPort = Number(process.env.DEV_API_PORT) || 5080; // env override exists for the tests only
const apiHost = "127.0.0.1";
let apiOwner = null;
const ownerOf = async () => (await portOwners(apiPort))[0] ?? null;
const looksLikeApi = (o) => !!o && /Handyman\.Api/i.test(`${o.name} ${o.command}`);
await check(`API on ${apiPort} answers /health`, async () => {
  const r = await http(`http://${apiHost}:${apiPort}/health`);
  if (r.status === 200 && /"status"\s*:\s*"ok"/.test(r.text)) { apiOwner = await ownerOf(); return { status: "OK", note: `http://${apiHost}:${apiPort}/health answers 200` }; }
  const o = await ownerOf();
  if (r.error || !o) return { status: "FAIL", note: `nothing answers on ${apiPort}`, next: "scripts/dev-up" };
  apiOwner = o;
  if (!looksLikeApi(o)) return { status: "FAIL", retry: false, note: `port ${apiPort} is held by something that is not the Handyman API: ${o.name} (PID ${o.pid})`, next: `scripts/dev-port ${apiPort}` };
  return { status: "FAIL", note: `the API answers /health with ${r.status} (is Supabase up?)`, next: "check the API log, then scripts/dev-up" };
});

// ---- API build current: process start time vs newest build output of the matching configuration ----
function newestBuild(config) {
  const dir = join(root, "backend", "src", "Handyman.Api", "bin");
  let best = null;
  for (const c of config ? [config] : ["Debug", "Release"]) {
    const cdir = join(dir, c);
    if (!existsSync(cdir)) continue;
    for (const f of readdirSync(cdir)) {
      const dll = join(cdir, f, "Handyman.Api.dll");
      if (existsSync(dll)) { const t = statSync(dll).mtime; if (!best || t > best.time) best = { time: t, config: c }; }
    }
  }
  return best;
}
const buildName = "API build is current";
if (names[`API on ${apiPort} answers /health`].status !== "OK") {
  skip(buildName, "skipped, the API is not answering");
} else if (!apiOwner) {
  skip(buildName, "skipped, could not identify the process on the port");
} else if (!looksLikeApi(apiOwner)) {
  results.push({ status: "FAIL", tries: 1, note: `port ${apiPort} answers /health but the process is ${apiOwner.name} (PID ${apiOwner.pid}), not the Handyman API`, next: `scripts/dev-port ${apiPort}`, retry: false });
  out(formatLine(buildName, results[results.length - 1]));
} else {
  const cfgMatch = /[\\/]bin[\\/](Debug|Release)[\\/]/i.exec(apiOwner.command);
  const nb = newestBuild(cfgMatch ? cfgMatch[1][0].toUpperCase() + cfgMatch[1].slice(1).toLowerCase() : null);
  const started = apiOwner.start ? new Date(apiOwner.start) : null;
  let r;
  if (!nb || !started) r = { status: "WARN", tries: 1, note: "could not compare the process start time with the build output", next: "scripts/dev-up" };
  else if (nb.time.getTime() > started.getTime() + 2000) {
    r = { status: "WARN", tries: 1, note: `API process started ${fmtStart(started.toISOString())}, newest ${nb.config} build ${fmtStart(nb.time.toISOString())}`, next: "scripts/dev-up (restarts the API from a fresh build)" };
  } else r = { status: "OK", tries: 1, note: `API started ${fmtStart(started.toISOString())}, newest ${nb.config} build ${fmtStart(nb.time.toISOString())}` };
  results.push(r); out(formatLine(buildName, r));
}

// ---- Playwright Chromium for the version in package-lock.json ----
const pwName = "Playwright Chromium installed";
const pwCmd = "cd frontend && npx playwright install chromium";
function pwCheck() {
  const lockFile = join(root, "frontend", "package-lock.json");
  if (!existsSync(lockFile)) return { status: "FAIL", retry: false, note: "frontend/package-lock.json not found" };
  let ver = "?";
  try { ver = JSON.parse(readFileSync(lockFile, "utf8")).packages["node_modules/@playwright/test"].version; } catch { /* keep ? */ }
  const bj = join(root, "frontend", "node_modules", "playwright-core", "browsers.json");
  if (!existsSync(bj)) return { status: "FAIL", retry: false, note: `frontend/node_modules is missing, cannot tell which Chromium @playwright/test ${ver} needs`, next: "cd frontend && npm ci && npx playwright install chromium" };
  const browsers = JSON.parse(readFileSync(bj, "utf8")).browsers;
  const dirOf = (n) => { const b = browsers.find((x) => x.name === n); return b ? `${n.replace(/-/g, "_")}-${b.revision}` : null; };
  const need = ["chromium", "chromium-headless-shell"].map(dirOf).filter(Boolean);
  const bp = process.env.PLAYWRIGHT_BROWSERS_PATH && process.env.PLAYWRIGHT_BROWSERS_PATH !== "0" ? process.env.PLAYWRIGHT_BROWSERS_PATH
    : isWin ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "ms-playwright")
      : process.platform === "darwin" ? join(homedir(), "Library", "Caches", "ms-playwright") : join(homedir(), ".cache", "ms-playwright");
  const missing = need.filter((d) => !existsSync(join(bp, d, "INSTALLATION_COMPLETE")));
  return missing.length
    ? { status: "FAIL", retry: false, note: `missing ${missing.join(", ")} for @playwright/test ${ver} in ${bp}`, next: pwCmd }
    : { status: "OK", note: `${need.join(", ")} present for @playwright/test ${ver}` };
}
let pw = await check(pwName, async () => pwCheck());
if (pw.status === "FAIL" && a.fix && pw.next === pwCmd) {
  out(`Running: ${pwCmd}`);
  const r = await runLine("npx playwright install chromium", { cwd: join(root, "frontend"), timeout: 900000 });
  results.pop();
  const again = pwCheck();
  const rr = r.code === 0 ? again : { ...again, status: "FAIL", note: `playwright install failed (exit ${r.code})` };
  results.push({ ...rr, tries: 1 });
  out(formatLine(pwName, { ...rr, tries: 1 }));
}

// ---- summary ----
const s = summarize(results);
out(s.line);
out(s.exitCode === 0 ? "Exit 0: no required check failed (warnings do not fail the run)." : "Exit 1: at least one required check failed.");
process.exit(s.exitCode);
