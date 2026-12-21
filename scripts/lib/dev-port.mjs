// dev-port <port> [--yes]: who holds a port; stop it after confirmation. Exit 0 free/stopped, 1 not stopped, 2 usage.
import { ensurePortFree, out, parseArgs } from "./dev-common.mjs";

const a = parseArgs(process.argv.slice(2), { flags: ["yes", "tty"], values: [] });
const port = Number(a._?.[0]);
if (a.error || a._.length !== 1 || !Number.isInteger(port) || port < 1 || port > 65535) {
  out(a.error ?? "Usage: dev-port <port> [--yes]");
  process.exit(2);
}
// --tty is passed by the .sh/.ps1 wrappers when a person is at the keyboard (node cannot tell in Git Bash/mintty).
const ok = await ensurePortFree(port, { yes: !!a.yes, tty: !!a.tty || !!process.stdin.isTTY });
process.exit(ok ? 0 : 1);
