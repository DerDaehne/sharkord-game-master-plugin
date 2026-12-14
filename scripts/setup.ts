// Fetches Sharkord and the plugin builder at pinned commits into .repos/ and
// links the SDK, the UI kit and the builder into node_modules; none of them
// is on npm.
import { $ } from "bun";
import { existsSync } from "node:fs";
import { mkdir, rm, symlink } from "node:fs/promises";
import { dirname, relative } from "node:path";

type Source = { dir: string; url: string; commit: string };

// The SDK version must match the server exactly, so the dev server runs from
// the same Sharkord checkout. Bump both commits together.
const SOURCES: Source[] = [
  {
    dir: ".repos/sharkord",
    url: "https://github.com/Sharkord/sharkord.git",
    commit: "f794ac026f570b2c064ddfd92a6e977083e58c76",
  },
  {
    dir: ".repos/plugin-builder",
    url: "https://github.com/Sharkord/plugin-builder.git",
    commit: "01ecf2936298aeffdc0af368b741e39e091149d4",
  },
];

// Plain symlinks instead of `bun link`: the global link registry is shared by
// every checkout on the machine and would point them all at the last one set up.
const LINKS: Record<string, string> = {
  "@sharkord/plugin-sdk": ".repos/sharkord/packages/plugin-sdk",
  "@sharkord/ui": ".repos/sharkord/packages/ui",
  "@sharkord/plugin-builder": ".repos/plugin-builder",
};

const DEFAULT_ENV = "SHARKORD_PLUGINS_PATH=.repos/sharkord/apps/server/data/plugins\n";

async function checkout({ dir, url, commit }: Source) {
  if (!existsSync(dir)) {
    await $`git init -q ${dir}`;
    await $`git -C ${dir} remote add origin ${url}`;
  }
  await $`git -C ${dir} fetch -q --depth 1 origin ${commit}`;
  await $`git -C ${dir} checkout -q --detach ${commit}`;

  const head = (await $`git -C ${dir} rev-parse HEAD`.text()).trim();
  if (head !== commit) {
    throw new Error(
      `SETUP_PIN_MISMATCH: ${dir} is at ${head}, expected ${commit}; delete ${dir} and run setup again`,
    );
  }
  console.log(`${dir} at ${head}`);
}

async function link(name: string, target: string) {
  const path = `node_modules/${name}`;
  await rm(path, { recursive: true, force: true });
  await mkdir(dirname(path), { recursive: true });
  await symlink(relative(dirname(path), target), path);
}

for (const source of SOURCES) {
  await checkout(source);
  // Also installs mediasoup's worker, which the dev server needs. --no-save:
  // the upstream lockfile can be stale, and a rewritten one blocks the next
  // checkout of a bumped pin.
  await $`bun install --no-save`.cwd(source.dir);
}

await $`bun install`;
for (const [name, target] of Object.entries(LINKS)) {
  await link(name, target);
}

if (!existsSync(".env")) {
  await Bun.write(".env", DEFAULT_ENV);
  console.log("Wrote .env with the dev server's plugin folder.");
}

console.log("Setup done.");
