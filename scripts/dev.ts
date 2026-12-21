// Runs the Sharkord dev server and client from the pinned checkout. One Ctrl-C,
// one SIGINT, SIGTERM or SIGHUP to this process, or closing its terminal stops
// both with everything they started.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

type App = { cwd: string; args: string[]; env: Record<string, string> };

const SERVER = ".repos/sharkord/apps/server";
const CLIENT = ".repos/sharkord/apps/client";

// DEV_SLOT moves every port by the same number, so that several checkouts can
// run side by side. Slot 0 starts both apps exactly as the host does.
const slot = process.env.DEV_SLOT || "0";
if (!/^[0-9]$/.test(slot)) {
  console.error(`DEV_BAD_SLOT: DEV_SLOT is "${slot}"; set it to a whole number from 0 to 9, or leave it out`);
  process.exit(1);
}
const APPS = slot === "0" ? hostApps() : shiftedApps(Number(slot));

function hostApps(): App[] {
  return [SERVER, CLIENT].map((cwd) => ({ cwd, args: [], env: {} }));
}

function shiftedApps(offset: number): App[] {
  const serverPort = String(4991 + offset);
  const voicePort = String(40000 + offset);
  const clientPort = String(5173 + offset);
  const clientConfig = join(import.meta.dirname, "dev-client.vite.ts");

  return [
    { cwd: SERVER, args: [], env: { SHARKORD_PORT: serverPort, SHARKORD_WEBRTC_PORT: voicePort } },
    {
      cwd: CLIENT,
      args: ["--port", clientPort, "--strictPort", "--config", clientConfig],
      env: { SERVER_PORT: serverPort },
    },
  ];
}

// A signal can be swallowed: mediasoup's Worker (node/lib/Worker.js) listens
// with process.once('SIGINT' | 'SIGTERM') and only closes its worker. `bun run`
// forwards SIGINT, so the server usually gets a second one, but not always;
// SIGTERM follows as a backstop and SIGKILL as the last resort.
// DEV_STOP_GRACE_MS shortens both waits, for tests.
const graceMs = Number(process.env.DEV_STOP_GRACE_MS) || 0;
const STOP_STEPS: [NodeJS.Signals, number][] = [
  ["SIGINT", graceMs || 5_000],
  ["SIGTERM", graceMs || 10_000],
];

const missing = [SERVER, CLIENT].filter((dir) => !existsSync(dir));
if (missing.length > 0) {
  console.error(`DEV_NO_CHECKOUT: ${missing.join(" and ")} missing; run \`bun run setup\` first`);
  process.exit(1);
}

// Each app runs in its own process group, so one signal reaches its whole
// tree (bun --watch and the mediasoup worker, vite and esbuild), not only `bun run`.
const children = APPS.map(({ cwd, args, env }) =>
  spawn("bun", ["dev", ...args], {
    cwd,
    env: { ...process.env, ...env },
    detached: true,
    stdio: ["ignore", "inherit", "inherit"],
  }),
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

// The children run in their own sessions, so closing the terminal only
// reaches this process; SIGHUP has to stop them too.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => stop(0));
}
for (const child of children) child.on("exit", () => stop(1));
