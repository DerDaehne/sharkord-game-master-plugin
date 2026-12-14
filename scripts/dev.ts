// Runs the Sharkord dev server and client from the pinned checkout. One Ctrl-C,
// or one SIGINT or SIGTERM to this process, stops both with everything they started.
import { spawn } from "node:child_process";

const APPS = [".repos/sharkord/apps/server", ".repos/sharkord/apps/client"];
const STOP_TIMEOUT_MS = 20_000;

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

let stopping = false;

async function stop(exitCode: number) {
  if (stopping) return;
  stopping = true;

  for (const child of children) signalGroup(child.pid!, "SIGINT");

  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (anyGroupAlive() && Date.now() < deadline) await Bun.sleep(200);

  if (anyGroupAlive()) {
    console.error(`DEV_STOP_TIMEOUT: still running ${STOP_TIMEOUT_MS / 1000} s after SIGINT; killing them`);
    for (const child of children) signalGroup(child.pid!, "SIGKILL");
    exitCode = 1;
  }
  process.exit(exitCode);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
for (const child of children) child.on("exit", () => stop(1));
