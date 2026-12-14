import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DEV_SCRIPT = join(import.meta.dir, "dev.ts");
const GRACE_MS = 300;
const TEST_TIMEOUT_MS = 15_000;

// Stands in for a Sharkord app: records its `bun run` parent, itself and a
// grandchild, then ignores the signals listed in FAKE_IGNORE_<NAME>.
function fakeApp(name: string): string {
  return `
const ignored = (process.env.FAKE_IGNORE_${name.toUpperCase()} ?? "").split(",").filter(Boolean);
for (const signal of ignored) process.on(signal, () => {});
const grandchild = Bun.spawn(["sleep", "1000"]);
await Bun.write("pids", [process.ppid, process.pid, grandchild.pid].join(" "));
setInterval(() => {}, 1000);
`;
}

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

function startDev(root: string, env: Record<string, string> = {}) {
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

test("dev before setup names the missing checkout and exits 1", async () => {
  const root = makeCheckout(false);
  const dev = startDev(root);

  expect(await dev.exited).toBe(1);
  expect(await new Response(dev.stderr).text()).toStartWith("DEV_NO_CHECKOUT");
}, TEST_TIMEOUT_MS);
