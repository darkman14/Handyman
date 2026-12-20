// Shared helpers for scripts/dev-port, dev-doctor and dev-up (the .sh and .ps1 files are thin wrappers around these).
// Node is used so both shells print the same messages and return the same exit codes. No dependencies.
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const isWin = process.platform === "win32";

// ---- config: .env.dev.local wins, then the environment, then the default (same order as dev-env) ----
export function readConfig(rootDir = root) {
  const cfg = {};
  const file = process.env.DEV_ENV_FILE || join(rootDir, ".env.dev.local"); // DEV_ENV_FILE: tests only
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").replace(/^﻿/, "").split(/\r?\n/)) {
      const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !line.trim().startsWith("#")) cfg[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
  const get = (k, def = "") => cfg[k] || process.env[k] || def;
  return {
    dockerIp: get("DOCKER_IP", "localhost"),
    lanIp: get("LAN_IP"),
    wslUser: get("WSL_USER"),
    supabaseCmd: get("SUPABASE_CMD", "npx supabase"),
  };
}

// ---- output with redaction: a known secret value never reaches the console ----
const secrets = new Set();
export function addSecret(v) { if (v && v.length >= 8) secrets.add(v); }
export function redact(text) {
  let t = String(text);
  for (const s of secrets) t = t.split(s).join("***");
  return t;
}
process.stdout.on("error", () => process.exit(0)); // reader closed the pipe (| head)
export function out(line = "") { process.stdout.write(redact(line) + "\n"); }

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- running commands ----
// run(file, args) -> { code, stdout, stderr }; never throws. shell:true only for command lines built by us.
export function run(file, args = [], { timeout = 60000, cwd, shell = false, env, input } = {}) {
  return new Promise((res) => {
    const child = execFile(file, args, { timeout, cwd, shell, env: env ? { ...process.env, ...env } : process.env, windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
        res({ code, stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), error: err });
      });
    if (input !== undefined) child.stdin.end(input);
  });
}
export const runLine = (line, opts = {}) => run(line, [], { ...opts, shell: true });

// ---- HTTP (fetch with a timeout); returns { status } or { error } ----
export async function http(url, { method = "GET", headers = {}, body, timeout = 5000 } = {}) {
  try {
    const r = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeout) });
    const text = await r.text();
    return { status: r.status, text };
  } catch (e) {
    return { error: e?.cause?.code || e?.name || "error" };
  }
}

// ---- TCP connect ----
import net from "node:net";
export function tcpOpen(host, port, timeout = 3000) {
  return new Promise((res) => {
    const s = net.connect({ host, port });
    const done = (ok) => { s.destroy(); res(ok); };
    s.setTimeout(timeout, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

// ---- who owns a port: [{ pid, name, command, start }] ----
export async function portOwners(port) {
  if (isWin) {
    const ps = `$ErrorActionPreference='SilentlyContinue'
$ids = @(Get-NetTCPConnection -State Listen -LocalPort ${Number(port)} | Select-Object -ExpandProperty OwningProcess -Unique)
$r = @(foreach ($i in $ids) { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$i"; $g = Get-Process -Id $i
  [pscustomobject]@{ pid=[int]$i; name=$(if($p){$p.Name}else{$g.ProcessName}); command=$(if($p.CommandLine){$p.CommandLine}elseif($p.ExecutablePath){$p.ExecutablePath}else{''}); start=$(if($g){$g.StartTime.ToString('o')}else{''}) } })
ConvertTo-Json -InputObject $r -Compress`;
    const r = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeout: 30000 });
    const t = r.stdout.trim();
    if (!t) return [];
    const parsed = JSON.parse(t);
    return (Array.isArray(parsed) ? parsed : [parsed]).filter((o) => o.pid > 0);
  }
  // Linux / macOS: lsof first, ss as fallback
  let pids = [];
  const l = await run("lsof", ["-nP", `-iTCP:${Number(port)}`, "-sTCP:LISTEN", "-t"]);
  pids = l.stdout.split(/\s+/).filter(Boolean);
  if (!pids.length && l.error?.code === "ENOENT") {
    const s = await run("ss", ["-ltnpH", `sport = :${Number(port)}`]);
    pids = [...s.stdout.matchAll(/pid=(\d+)/g)].map((m) => m[1]);
  }
  const owners = [];
  for (const pid of [...new Set(pids)]) {
    const p = await run("ps", ["-p", pid, "-o", "lstart=", "-o", "comm=", "-o", "args="]);
    const m = /^\s*(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(\S+)\s+(.*)$/.exec(p.stdout.trim());
    owners.push({ pid: Number(pid), name: m?.[2] ?? "unknown", command: m?.[3] ?? "", start: m ? new Date(m[1]).toISOString() : "" });
  }
  return owners;
}

export async function killTree(pid) {
  if (isWin) {
    const r = await run("taskkill", ["/PID", String(pid), "/T", "/F"]);
    return { ok: r.code === 0, reason: (r.stderr || r.stdout).trim() };
  }
  try { process.kill(pid, "SIGKILL"); return { ok: true }; } catch (e) { return { ok: false, reason: e.message }; }
}

export function fmtStart(iso) {
  if (!iso) return "unknown";
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// ---- the AC2 to AC4 port check; returns true when the port is free at the end ----
// opts: { yes, tty }. tty = a person can answer. Messages are identical in every shell.
export async function ensurePortFree(port, { yes = false, tty = false, exitInfo } = {}) {
  const owners = await portOwners(port);
  if (!owners.length) { out(`Port ${port} is free.`); return true; }
  for (const o of owners) {
    out(`Port ${port} is held by:`);
    out(`  PID:      ${o.pid}`);
    out(`  Name:     ${o.name}`);
    out(`  Command:  ${o.command || "unknown"}`);
    out(`  Started:  ${fmtStart(o.start)}`);
  }
  if (!yes && !tty) {
    out(`Not stopping anything: no interactive terminal. Run again with --yes to stop it, or stop it yourself.`);
    if (exitInfo) exitInfo.reason = "noninteractive";
    return false;
  }
  for (const o of owners) {
    if (!yes) {
      const answer = await ask(`Stop process ${o.pid} (${o.name})? [y/N] `);
      if (!/^y(es)?$/i.test(answer.trim())) { out(`Left process ${o.pid} running.`); if (exitInfo) exitInfo.reason = "declined"; return false; }
    }
    const k = await killTree(o.pid);
    if (!k.ok) {
      out(`Could not stop process ${o.pid} (${o.name}): ${k.reason || "unknown error"}. It may belong to another user or need elevation; stop it as that user or from an elevated shell.`);
      if (exitInfo) exitInfo.reason = "failed";
      return false;
    }
    out(`Stopped process ${o.pid} (${o.name}).`);
  }
  for (let i = 0; i < 10; i++) {
    if (!(await portOwners(port)).length) { out(`Port ${port} is free.`); return true; }
    await sleep(500);
  }
  out(`Port ${port} is still in use after stopping the process.`);
  if (exitInfo) exitInfo.reason = "failed";
  return false;
}

function ask(question) {
  return new Promise((res) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    let answered = false;
    rl.question(question, (a) => { answered = true; rl.close(); res(a); });
    rl.once("close", () => { if (!answered) res(""); });
  });
}

// ---- retries (AC12 to AC15) ----
// fn() -> { status: "OK"|"WARN"|"FAIL"|"SKIP", note, retry?: boolean }. Only FAIL with retry !== false is retried.
export async function withRetry(fn, { tries = 5, delayMs = 2000, sleepFn = sleep } = {}) {
  let attempt = 0, r;
  while (true) {
    attempt++;
    r = await fn(attempt);
    if (r.status !== "FAIL" || r.retry === false || attempt >= tries) break;
    await sleepFn(delayMs);
  }
  return { ...r, tries: attempt };
}

export function formatLine(name, r) {
  let tail = "";
  if (r.tries > 1) tail = r.status === "FAIL" ? ` (failed after ${r.tries} tries)` : ` (passed after ${r.tries} tries)`;
  return `${r.status.padEnd(4)} ${name}: ${r.note}${tail}${r.next ? `. Next: ${r.next}` : ""}`;
}

export function summarize(results) {
  const c = { OK: 0, WARN: 0, FAIL: 0, SKIP: 0, retried: 0 };
  for (const r of results) { c[r.status]++; if (r.tries > 1) c.retried++; }
  return { counts: c, line: `${c.OK} OK, ${c.WARN} WARN, ${c.FAIL} FAIL, ${c.SKIP} SKIP, ${c.retried} needed retries`, exitCode: c.FAIL > 0 ? 1 : 0 };
}

// ---- supabase keys in memory (never written, never printed) ----
let statusCache;
export async function supabaseEnv(cfg) {
  if (statusCache) return statusCache;
  const r = await runLine(`${cfg.supabaseCmd} status -o env`, { cwd: root, timeout: 60000 });
  const v = {};
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = /^([A-Z_]+)="?(.*?)"?\s*$/.exec(line);
    if (m) v[m[1]] = m[2];
  }
  v.anon = v.ANON_KEY || v.PUBLISHABLE_KEY || "";
  v.service = v.SERVICE_ROLE_KEY || v.SECRET_KEY || "";
  addSecret(v.anon); addSecret(v.service); addSecret(v.JWT_SECRET); addSecret(v.S3_PROTOCOL_ACCESS_KEY_SECRET);
  if (v.anon || v.service) { statusCache = v; return v; }
  return null; // not cached: Supabase may still be starting
}
export function resetSupabaseEnv() { statusCache = undefined; }

export function parseArgs(argv, spec) {
  // spec: { flags: ["yes", ...], values: ["tries", ...] }
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      if (spec.flags.includes(k)) o[k] = true;
      else if (spec.values.includes(k)) { o[k] = argv[++i]; if (o[k] === undefined) return { error: `Option --${k} needs a value.` }; }
      else return { error: `Unknown option ${a}.` };
    } else o._.push(a);
  }
  return o;
}

export { spawn, existsSync, join };
