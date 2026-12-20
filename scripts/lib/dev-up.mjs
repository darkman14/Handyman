// dev-up [--debug] [--yes] [--timeout <seconds>]: port check, fresh build, start the API in the background, wait for /health.
import { closeSync, openSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import {
  ensurePortFree, existsSync, http, join, killTree, out, parseArgs, readConfig, root, run, sleep, spawn,
} from "./dev-common.mjs";

const a = parseArgs(process.argv.slice(2), { flags: ["debug", "yes", "tty"], values: ["timeout"] });
const timeout = a.timeout === undefined ? 60 : Number(a.timeout);
if (a.error || a._.length || !(timeout > 0)) { out(a.error ?? "Usage: dev-up [--debug] [--yes] [--timeout <seconds>]"); process.exit(2); }
const config = a.debug ? "Debug" : "Release";
const cfg = readConfig();
const port = 5080;
const proj = join(root, "backend", "src", "Handyman.Api");

// 1. the port must be free (same check and prompts as dev-port)
if (!(await ensurePortFree(port, { yes: !!a.yes, tty: !!a.tty || !!process.stdin.isTTY }))) {
  out(`Not building or starting anything: port ${port} is not free.`);
  process.exit(1);
}

// 2. fresh build
out(`Building the API (${config})...`);
const b = await run("dotnet", ["build", join(proj, "Handyman.Api.csproj"), "-c", config, "-v", "q", "--nologo"], { timeout: 900000, cwd: root });
if (b.code !== 0) {
  const lines = (b.stdout + "\n" + b.stderr).split(/\r?\n/).filter((l) => /error|warn.*as error|Build FAILED/i.test(l));
  out(`Build failed (exit ${b.code}). Errors:`);
  for (const l of [...new Set(lines)].slice(0, 30)) out("  " + l.trim());
  out("Nothing started.");
  process.exit(1);
}

// 3. start in the background (Development: the API itself binds http://0.0.0.0:5080, same as `dotnet run`)
let dll = null;
const bin = join(proj, "bin", config);
if (existsSync(bin)) for (const f of readdirSync(bin)) if (existsSync(join(bin, f, "Handyman.Api.dll"))) dll = join(bin, f, "Handyman.Api.dll");
if (!dll) { out(`Build output Handyman.Api.dll not found under ${bin}.`); process.exit(1); }
const log = join(proj, "bin", "dev-api.log");
writeFileSync(log, "");
const fd = openSync(log, "a");
const child = spawn("dotnet", [dll], {
  cwd: proj, detached: true, windowsHide: true, stdio: ["ignore", fd, fd],
  env: { ...process.env, ASPNETCORE_ENVIRONMENT: "Development" },
});
closeSync(fd);
let exited = false;
child.on("exit", () => { exited = true; });
child.unref();

// 4. wait for /health 200
const deadline = Date.now() + timeout * 1000;
let ok = false;
while (Date.now() < deadline && !exited) {
  const r = await http(`http://127.0.0.1:${port}/health`, { timeout: 3000 });
  if (r.status === 200) { ok = true; break; }
  await sleep(1000);
}
if (!ok) {
  out(exited ? "The API process exited before answering /health." : `The API did not answer /health within ${timeout} s (is Supabase running? try scripts/dev-doctor).`);
  out(`Last lines of ${log}:`);
  const tail = readFileSync(log, "utf8").split(/\r?\n/).filter(Boolean).slice(-20);
  for (const l of tail) out("  " + l);
  if (!exited) await killTree(child.pid);
  out("Stopped the process dev-up started.");
  process.exit(1);
}
const host = cfg.lanIp || "localhost";
out(`API is up: http://${host}:${port}  (health: http://${host}:${port}/health)`);
out(`PID: ${child.pid}`);
out(`Build configuration: ${config}`);
out(`Log: ${log}`);
process.exit(0);
