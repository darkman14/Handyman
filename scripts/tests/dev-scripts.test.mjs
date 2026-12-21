// Run: node --test scripts/tests/dev-scripts.test.mjs   (Windows, Linux, macOS; no Supabase needed)
// Covers dev-port (AC1 to AC4), the retry logic (AC12 to AC15) with a fake endpoint, and the dev-doctor API lines (AC8, AC14).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { formatLine, http, summarize, withRetry } from "../lib/dev-common.mjs";

const lib = join(dirname(fileURLToPath(import.meta.url)), "..", "lib");
const dev = (script, args, { input, env } = {}) =>
  spawnSync(process.execPath, [join(lib, script), ...args], { input: input ?? "", encoding: "utf8", env: { ...process.env, ...env }, timeout: 120000 });

const children = [];
function listen(port) {
  const c = spawn(process.execPath, ["-e", `require("http").createServer((q,r)=>r.end("hi")).listen(${port}, "127.0.0.1")`], { stdio: "ignore" });
  children.push(c);
  return new Promise((res) => setTimeout(() => res(c), 1500));
}
after(() => children.forEach((c) => { try { c.kill(); } catch { /* gone */ } }));
const alive = async (port) => (await http(`http://127.0.0.1:${port}/`, { timeout: 1500 })).status === 200;

describe("dev-port", () => {
  it("AC1 free port: says so, exit 0", () => {
    const r = dev("dev-port.mjs", ["59871"]);
    assert.equal(r.status, 0); assert.match(r.stdout, /Port 59871 is free\./);
  });
  it("AC2/AC3 names the owner, n keeps it, y stops it", async () => {
    await listen(59872);
    const no = dev("dev-port.mjs", ["59872", "--tty"], { input: "n\n" });
    assert.notEqual(no.status, 0);
    for (const k of ["PID:", "Name:", "Command:", "Started:"]) assert.match(no.stdout, new RegExp(k));
    assert.match(no.stdout, /Stop process \d+ \(.+\)\? \[y\/N\]/);
    assert.ok(await alive(59872));
    const enter = dev("dev-port.mjs", ["59872", "--tty"], { input: "\n" });
    assert.notEqual(enter.status, 0); assert.ok(await alive(59872));
    const yes = dev("dev-port.mjs", ["59872", "--tty"], { input: "y\n" });
    assert.equal(yes.status, 0); assert.match(yes.stdout, /Port 59872 is free\./);
    assert.ok(!(await alive(59872)));
  });
  it("AC4 no terminal: refuses without --yes, stops with --yes", async () => {
    await listen(59873);
    const r = dev("dev-port.mjs", ["59873"]);
    assert.notEqual(r.status, 0); assert.match(r.stdout, /Not stopping anything/); assert.ok(await alive(59873));
    const y = dev("dev-port.mjs", ["59873", "--yes"]);
    assert.equal(y.status, 0); assert.ok(!(await alive(59873)));
  });
  it("usage error exits 2", () => assert.equal(dev("dev-port.mjs", []).status, 2));
});

describe("retry logic (fake endpoint)", () => {
  async function fake(failFirst) {
    let n = 0;
    const s = createServer((q, r) => { n++; r.statusCode = n <= failFirst ? 503 : 200; r.end("x"); });
    await new Promise((r) => s.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${s.address().port}/`;
    const fn = async () => ((await http(url)).status === 200 ? { status: "OK", note: "up" } : { status: "FAIL", note: "down" });
    return { fn, close: () => s.close(), count: () => n };
  }
  const noSleep = { delayMs: 2000, sleepFn: async () => {} };

  it("AC12 never answers: 5 tries then FAIL with the note; --tries 1 reports at once", async () => {
    const f = await fake(1000);
    const pauses = [];
    const r = await withRetry(f.fn, { tries: 5, delayMs: 2000, sleepFn: async (ms) => pauses.push(ms) });
    assert.equal(r.status, "FAIL"); assert.equal(r.tries, 5); assert.equal(f.count(), 5);
    assert.deepEqual(pauses, [2000, 2000, 2000, 2000]);
    assert.match(formatLine("Storage", r), /\(failed after 5 tries\)/);
    const one = await withRetry(f.fn, { tries: 1, ...noSleep });
    assert.equal(one.tries, 1); assert.doesNotMatch(formatLine("Storage", one), /tries/);
    f.close();
  });
  it("AC13 answers from the third try: OK with a note, counted as passed", async () => {
    const f = await fake(2);
    const r = await withRetry(f.fn, { tries: 5, ...noSleep });
    assert.equal(r.status, "OK"); assert.equal(r.tries, 3);
    assert.match(formatLine("Storage", r), /\(passed after 3 tries\)/);
    const s = summarize([r]); assert.equal(s.exitCode, 0); assert.equal(s.counts.retried, 1);
    f.close();
  });
  it("AC14 a result that cannot change is not retried", async () => {
    let calls = 0;
    const r = await withRetry(async () => { calls++; return { status: "FAIL", retry: false, note: "missing" }; }, { tries: 5, ...noSleep });
    assert.equal(calls, 1); assert.doesNotMatch(formatLine("Chromium", r), /tries/);
  });
  it("AC15 exit code: warnings pass, a FAIL fails; summary counts", () => {
    assert.equal(summarize([{ status: "OK", tries: 1 }, { status: "WARN", tries: 1 }, { status: "SKIP", tries: 1 }]).exitCode, 0);
    const s = summarize([{ status: "OK", tries: 1 }, { status: "FAIL", tries: 5 }]);
    assert.equal(s.exitCode, 1); assert.match(s.line, /1 OK, 0 WARN, 1 FAIL, 0 SKIP, 1 needed retries/);
  });
});

describe("dev-doctor API lines", () => {
  const env = (port) => ({ DEV_API_PORT: String(port), DEV_ENV_FILE: "none", DOCKER_IP: "127.0.0.2" });
  it("AC8/AC14 a non-API process on the port: named, reported at once, nothing to wait for", async () => {
    await listen(59874);
    const t = Date.now();
    const r = dev("dev-doctor.mjs", ["--tries", "3", "--retry-delay", "0"], { env: env(59874) });
    const line = r.stdout.split("\n").find((l) => l.includes("answers /health"));
    assert.match(line, /^FAIL .*not the Handyman API: .+ \(PID \d+\)/); assert.doesNotMatch(line, /tries/);
    assert.notEqual(r.status, 0);
    dev("dev-port.mjs", ["59874", "--yes"]);
  });
  it("AC8 nothing on the port: FAIL naming dev-up", () => {
    const r = dev("dev-doctor.mjs", ["--tries", "2", "--retry-delay", "0"], { env: env(59875) });
    assert.match(r.stdout, /FAIL API on 59875 answers \/health: nothing answers on 59875 \(failed after 2 tries\)\. Next: scripts\/dev-up/);
  });
});
