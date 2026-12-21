import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DEV_SCRIPT = join(import.meta.dir, "dev.ts");
const GRACE_MS = 300;
const TEST_TIMEOUT_MS = 15_000;

// Stands in for a Sharkord app: records its arguments and ports, then its
// `bun run` parent, itself and a grandchild, and ignores the signals listed in
// FAKE_IGNORE_<NAME>. With FAKE_STUBBORN_GRANDCHILD_<NAME>=1 the grandchild
// ignores SIGINT and outlives the app.
function fakeApp(name: string): string {
  const suffix = name.toUpperCase();
  return `
const ignored = (process.env.FAKE_IGNORE_${suffix} ?? "").split(",").filter(Boolean);
for (const signal of ignored) process.on(signal, () => {});
const trap = process.env.FAKE_STUBBORN_GRANDCHILD_${suffix} === "1" ? "trap '' INT; " : "";
const grandchild = Bun.spawn(["sh", "-c", trap + "touch grandchild-ready; exec sleep 1000"]);
while (!(await Bun.file("grandchild-ready").exists())) await Bun.sleep(10);
const { SHARKORD_PORT, SHARKORD_WEBRTC_PORT, SERVER_PORT } = process.env;
await Bun.write("launch.json", JSON.stringify({ args: process.argv.slice(2), SHARKORD_PORT, SHARKORD_WEBRTC_PORT, SERVER_PORT }));
await Bun.write("pids", [process.ppid, process.pid, grandchild.pid].join(" "));
setInterval(() => {}, 1000);
`;
}

const CLIENT_APP_INDEX = 4;

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function makeCheckout(withApps: boolean): string {
  const root = mkdtempSync(join(tmpdir(), "dev-test-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  if (!withApps) return root;

  for (const name of ["server", "client"]) {
    const dir = join(root, ".repos/sharkord/apps", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { dev: "bun app.ts" } }));
    writeFileSync(join(dir, "app.ts"), fakeApp(name));
  }
  return root;
}

function startDev(root: string, env: Record<string, string | undefined> = {}) {
  const dev = Bun.spawn(["bun", DEV_SCRIPT], {
    cwd: root,
    env: { ...process.env, DEV_STOP_GRACE_MS: String(GRACE_MS), ...env },
    stdout: "ignore",
    stderr: "pipe",
  });
  cleanups.push(() => killQuietly(dev.pid));
  return dev;
}

function killQuietly(pid: number) {
  try {
    process.kill(pid, "SIGKILL");
  } catch {}
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor<T>(probe: () => T | undefined, timeoutMs: number): Promise<T | undefined> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = probe();
    if (value !== undefined) return value;
    await Bun.sleep(50);
  }
  return probe();
}

function readPids(root: string): number[] | undefined {
  const files = ["server", "client"].map((name) => join(root, ".repos/sharkord/apps", name, "pids"));
  if (!files.every((file) => existsSync(file) && readFileSync(file, "utf8").length > 0)) return undefined;
  return files.flatMap((file) => readFileSync(file, "utf8").split(" ").map(Number));
}

async function startedApps(root: string): Promise<number[]> {
  const pids = await waitFor(() => readPids(root), 10_000);
  expect(pids).toBeDefined();
  for (const pid of pids!) cleanups.push(() => killQuietly(pid));
  expect(pids!.every(isAlive)).toBe(true);
  return pids!;
}

function launchOf(root: string, name: string) {
  return JSON.parse(readFileSync(join(root, ".repos/sharkord/apps", name, "launch.json"), "utf8"));
}

async function survivors(pids: number[]): Promise<number[]> {
  await waitFor(() => (pids.some(isAlive) ? undefined : true), 3_000);
  return pids.filter(isAlive);
}

test("SIGHUP, as when the terminal closes, stops both apps with their children", async () => {
  const root = makeCheckout(true);
  const dev = startDev(root);
  const pids = await startedApps(root);

  dev.kill("SIGHUP");

  expect(await dev.exited).toBe(0);
  expect(await survivors(pids)).toEqual([]);
}, TEST_TIMEOUT_MS);

test("a server that ignores SIGINT is stopped with SIGTERM after the grace time", async () => {
  const root = makeCheckout(true);
  const dev = startDev(root, { FAKE_IGNORE_SERVER: "SIGINT" });
  const pids = await startedApps(root);
  const start = Date.now();

  dev.kill("SIGINT");

  expect(await dev.exited).toBe(0);
  expect(Date.now() - start).toBeGreaterThanOrEqual(GRACE_MS);
  expect(await new Response(dev.stderr).text()).not.toContain("DEV_STOP_TIMEOUT");
  expect(await survivors(pids)).toEqual([]);
}, TEST_TIMEOUT_MS);

test("a server that ignores SIGINT and SIGTERM is killed and dev exits 1", async () => {
  const root = makeCheckout(true);
  const dev = startDev(root, { FAKE_IGNORE_SERVER: "SIGINT,SIGTERM" });
  const pids = await startedApps(root);

  dev.kill("SIGTERM");

  expect(await dev.exited).toBe(1);
  expect(await new Response(dev.stderr).text()).toContain("DEV_STOP_TIMEOUT");
  expect(await survivors(pids)).toEqual([]);
}, TEST_TIMEOUT_MS);

test("a grandchild that outlives its app is still stopped", async () => {
  const root = makeCheckout(true);
  const dev = startDev(root, { FAKE_STUBBORN_GRANDCHILD_CLIENT: "1" });
  const pids = await startedApps(root);

  dev.kill("SIGINT");

  expect(await dev.exited).toBe(0);
  expect(await survivors(pids)).toEqual([]);
}, TEST_TIMEOUT_MS);

test("when one app exits, dev stops the other and exits 1", async () => {
  const root = makeCheckout(true);
  const dev = startDev(root);
  const pids = await startedApps(root);

  process.kill(pids[CLIENT_APP_INDEX]!, "SIGKILL");

  const outcome = await Promise.race([dev.exited, Bun.sleep(5_000).then(() => "still running")]);
  expect(outcome).toBe(1);
  expect(await survivors(pids)).toEqual([]);
}, TEST_TIMEOUT_MS);

test("without DEV_SLOT both apps start with no arguments and no port of their own", async () => {
  const root = makeCheckout(true);
  startDev(root, { DEV_SLOT: undefined, SHARKORD_PORT: undefined, SHARKORD_WEBRTC_PORT: undefined, SERVER_PORT: undefined });
  await startedApps(root);

  expect(launchOf(root, "server")).toEqual({ args: [] });
  expect(launchOf(root, "client")).toEqual({ args: [] });
}, TEST_TIMEOUT_MS);

test("DEV_SLOT=2 moves the server, voice and client ports by two", async () => {
  const root = makeCheckout(true);
  startDev(root, { DEV_SLOT: "2" });
  await startedApps(root);

  expect(launchOf(root, "server")).toMatchObject({ args: [], SHARKORD_PORT: "4993", SHARKORD_WEBRTC_PORT: "40002" });
  expect(launchOf(root, "client")).toMatchObject({
    args: ["--port", "5175", "--strictPort", "--config", join(import.meta.dir, "dev-client.vite.ts")],
    SERVER_PORT: "4993",
  });
}, TEST_TIMEOUT_MS);

test.each(["-1", "10", "x", "1.5"])("DEV_SLOT=%s is rejected before anything starts", async (slot) => {
  const root = makeCheckout(true);
  const dev = startDev(root, { DEV_SLOT: slot });

  const outcome = await Promise.race([dev.exited, Bun.sleep(5_000).then(() => "still running")]);
  const pids = readPids(root) ?? [];
  for (const pid of pids) cleanups.push(() => killQuietly(pid));
  expect(outcome).toBe(1);
  expect(pids).toEqual([]);
  expect(await new Response(dev.stderr).text()).toStartWith("DEV_BAD_SLOT");
}, TEST_TIMEOUT_MS);

test("dev before setup names the missing checkout and exits 1", async () => {
  const root = makeCheckout(false);
  const dev = startDev(root);

  expect(await dev.exited).toBe(1);
  expect(await new Response(dev.stderr).text()).toStartWith("DEV_NO_CHECKOUT");
}, TEST_TIMEOUT_MS);
