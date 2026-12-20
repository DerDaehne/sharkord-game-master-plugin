import type { PluginContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";
import { registerCharacters } from "./characters";
import { registerCombat } from "./combat";
import { registerHelp } from "./help";
import { PLUGIN_PERMISSIONS } from "./rights";
import { registerLanguageAdoption } from "./language";
import { registerRoll } from "./roll";
import { createWriteQueue } from "./write-queue";

const writeQueue = createWriteQueue();

const onLoad = async (ctx: PluginContext<GameMasterContract>) => {
  // The host refuses a command or an action that names a permission not declared yet.
  ctx.permissions.register(PLUGIN_PERMISSIONS);
  ctx.actions.register({
    name: "ping",
    description: "Answers pong, so the client can check that it reaches the server.",
    executes: async () => "pong",
  });
  const characters = await registerCharacters(ctx, writeQueue);
  registerRoll(ctx, characters);
  registerCombat(ctx, writeQueue, characters);
  registerHelp(ctx, characters.languages);
  registerLanguageAdoption(ctx, characters.languages);

  // Pages stay hidden until the plugin enables its UI.
  ctx.ui.enable();
};

// Character writes still running finish before the host drops the plugin.
const onUnload = async () => {
  await writeQueue.settle();
};

export { onLoad, onUnload };
