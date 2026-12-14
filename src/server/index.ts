import type { PluginContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";
import { registerCharacters } from "./characters";
import { registerRoll } from "./roll";
import { createWriteQueue } from "./write-queue";

const writeQueue = createWriteQueue();

const onLoad = async (ctx: PluginContext<GameMasterContract>) => {
  ctx.actions.register({
    name: "ping",
    description: "Answers pong, so the client can check that it reaches the server.",
    executes: async () => "pong",
  });
  registerRoll(ctx);
  await registerCharacters(ctx, writeQueue);

  // Pages stay hidden until the plugin enables its UI.
  ctx.ui.enable();
};

// Character writes still running finish before the host drops the plugin.
const onUnload = async () => {
  await writeQueue.settle();
};

export { onLoad, onUnload };
