import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import clientConfig, { serverPortPlugin } from "./dev-client.vite";

const CLIENT_SRC = join(import.meta.dir, "../.repos/sharkord/apps/client/src");
const HOST_FILE = join(CLIENT_SRC, "helpers/get-file-url.ts");

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function temporaryFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "dev-client-test-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "get-file-url.ts");
  writeFileSync(file, content);
  return file;
}

function pluginOfConfig(serverPort: string) {
  const previous = process.env.SERVER_PORT;
  process.env.SERVER_PORT = serverPort;
  try {
    const { plugins } = clientConfig({ mode: "development", command: "serve" });
    return plugins.at(-1) as ReturnType<typeof serverPortPlugin>;
  } finally {
    if (previous === undefined) delete process.env.SERVER_PORT;
    else process.env.SERVER_PORT = previous;
  }
}

test("the pinned client's server address gets the new port and nothing else changes", () => {
  const code = readFileSync(HOST_FILE, "utf8");
  const [before, after, ...more] = code.split("}:4991`");
  expect(after).toBeDefined();
  expect(more).toEqual([]);

  expect(pluginOfConfig("4993").transform(code, HOST_FILE)).toBe(`${before}}:4993\`${after}`);
});

test("a client file other than the one with the server address is left alone", () => {
  const plugin = serverPortPlugin(HOST_FILE, 4993);

  expect(plugin.transform("const port = ':4991';", join(CLIENT_SRC, "main.tsx"))).toBeUndefined();
});

test("the pinned client names port 4991 in one source file only", () => {
  const files = [...new Bun.Glob("**/*.{ts,tsx}").scanSync(CLIENT_SRC)];

  const naming = files.filter((file) => readFileSync(join(CLIENT_SRC, file), "utf8").includes("4991"));

  expect(naming).toEqual(["helpers/get-file-url.ts"]);
});

test("a client file without the known port stops the client before it starts", () => {
  const file = temporaryFile("const host = `${window.location.hostname}:5000`;");

  expect(() => serverPortPlugin(file, 4993)).toThrow("DEV_CLIENT_PORT_NOT_FOUND");
});

test("a missing client file stops the client before it starts", () => {
  const file = temporaryFile("");
  rmSync(file);

  expect(() => serverPortPlugin(file, 4993)).toThrow("DEV_CLIENT_PORT_NOT_FOUND");
});
