import type { PluginContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";

const onLoad = (ctx: PluginContext<GameMasterContract>) => {
  ctx.actions.register({
    name: "ping",
    description: "Answers pong, so the client can check that it reaches the server.",
    executes: async () => "pong",
  });

  // Pages stay hidden until the plugin enables its UI.
  ctx.ui.enable();
};

// Nothing to clean up yet; the server warns about plugins without onUnload.
const onUnload = () => {};

export { onLoad, onUnload };
