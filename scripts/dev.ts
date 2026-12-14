// Runs the Sharkord dev server and client from the pinned checkout. One Ctrl-C,
// or one SIGINT or SIGTERM to this process, stops both with everything they started.
import { spawn } from "node:child_process";

const APPS = [".repos/sharkord/apps/server", ".repos/sharkord/apps/client"];
// The server does not always exit on the first signal (seen with a client
// logged in) but does on the second, so SIGINT is followed by SIGTERM;
// SIGKILL is the last resort.
const STOP_STEPS: [NodeJS.Signals, number][] = [
  ["SIGINT", 5_000],
  ["SIGTERM", 10_000],
];

// Each app runs in its own process group, so one signal reaches its whole
// tree (bun --watch and the mediasoup worker, vite and esbuild), not only `bun run`.
const children = APPS.map((cwd) =>
  spawn("bun", ["dev"], { cwd, detached: true, stdio: ["ignore", "inherit", "inherit"] }),
);

function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}

function anyGroupAlive(): boolean {
  return children.some((child) => signalGroup(child.pid!, 0));
}

async function signalAndWait(signal: NodeJS.Signals, timeoutMs: number) {
  for (const child of children) signalGroup(child.pid!, signal);

  const deadline = Date.now() + timeoutMs;
  while (anyGroupAlive() && Date.now() < deadline) await Bun.sleep(200);
}

let stopping = false;

async function stop(exitCode: number) {
  if (stopping) return;
  stopping = true;

  for (const [signal, timeoutMs] of STOP_STEPS) {
    if (anyGroupAlive()) await signalAndWait(signal, timeoutMs);
  }

  if (anyGroupAlive()) {
    console.error("DEV_STOP_TIMEOUT: server or client ignored SIGINT and SIGTERM; killing them");
    for (const child of children) signalGroup(child.pid!, "SIGKILL");
    exitCode = 1;
  }
  process.exit(exitCode);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
for (const child of children) child.on("exit", () => stop(1));
