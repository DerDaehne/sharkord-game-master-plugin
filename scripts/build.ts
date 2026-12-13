// Builds the plugin into dist/<plugin id>/; with --install it also copies it
// into the server's plugin folder from SHARKORD_PLUGINS_PATH (read from .env).
import { build } from "@sharkord/plugin-builder";
import { PLUGIN_SDK_VERSION } from "@sharkord/plugin-sdk";
import { cp, rm } from "node:fs/promises";
import { basename, join } from "node:path";

const install = process.argv.includes("--install");
const pluginsPath = process.env.SHARKORD_PLUGINS_PATH;

if (install && !pluginsPath) {
  console.error(
    "INSTALL_NO_TARGET: SHARKORD_PLUGINS_PATH is not set; run `bun run setup` or set it in .env to the server's data/plugins folder",
  );
  process.exit(1);
}

const result = await build({ sdkVersion: PLUGIN_SDK_VERSION });

if (install && pluginsPath) {
  const target = join(pluginsPath, basename(result.outDir));
  await rm(target, { recursive: true, force: true });
  await cp(result.outDir, target, { recursive: true });
  console.log(`Installed into ${target}; restart the server to load this build.`);
}
