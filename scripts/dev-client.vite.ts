// Vite config of the dev client when DEV_SLOT shifts the ports: the pinned
// client's own config, plus the server port that its sources hard-code.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import hostConfig from "../.repos/sharkord/apps/client/vite.config";

const HOST_PORT = ":4991";
const HOST_FILE = join(import.meta.dirname, "../.repos/sharkord/apps/client/src/helpers/get-file-url.ts");

/** Throws when `file` no longer names the port, because the client would then talk to another slot's server. */
export function serverPortPlugin(file: string, port: number) {
  if (!existsSync(file) || !readFileSync(file, "utf8").includes(HOST_PORT)) {
    throw new Error(
      `DEV_CLIENT_PORT_NOT_FOUND: no "${HOST_PORT}" in ${file}; adapt scripts/dev-client.vite.ts to the pinned Sharkord, or run without DEV_SLOT`,
    );
  }

  // Vite passes resolved paths, and .repos can be a symlink.
  const moduleId = realpathSync(file);
  return {
    name: "dev-server-port",
    enforce: "pre" as const,
    transform: (code: string, id: string) =>
      id === moduleId ? code.replaceAll(HOST_PORT, `:${port}`) : undefined,
  };
}

export default (env: Parameters<typeof hostConfig>[0]) => {
  const config = hostConfig(env);
  return { ...config, plugins: [config.plugins, serverPortPlugin(HOST_FILE, Number(process.env.SERVER_PORT))] };
};
