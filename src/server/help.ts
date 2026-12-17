import type { PluginContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";

export { HELP_LINES, ROLL_EXAMPLES } from "../help-text";

/** The host shows a command's answer as a toast that closes after about four seconds, so the answer is only the essentials. */
export const HELP_SHORT =
  'Characters and help: "Dragonbane" page in the sidebar. Dice: /db-roll, term = 2d6+1. Game master: join voice with the players, then /db-combat, sub = start.';

export function registerHelp(ctx: PluginContext<GameMasterContract>) {
  ctx.commands.register({
    name: "help-gamemaster",
    description: "Show what this plugin can do and how to start",
    // Only the caller sees the answer; nothing is posted to the channel.
    ephemeral: true,
    executes: async () => HELP_SHORT,
  });
}
