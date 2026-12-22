import { expect, test } from "bun:test";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

test("the changelog's newest entry is the version of the package", async () => {
  const { version } = await Bun.file(join(root, "package.json")).json();
  const changelog = await Bun.file(join(root, "CHANGELOG.md")).text();
  expect(changelog.match(/^## (\S+) \(\d{4}-\d{2}-\d{2}\)$/m)?.[1]).toBe(version);
});
