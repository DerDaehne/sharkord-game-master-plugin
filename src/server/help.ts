import type { PluginContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";

/**
 * One sentence per entry; the host shows the answer as plain text in a toast that closes after a few
 * seconds and folds line breaks into spaces, so keep it short. Add a sentence when a feature lands.
 */
export const HELP_LINES = [
  "Game master helper for pen and paper sessions.",
  'Page "Dragonbane": create a character, set it as active, edit or delete it; its name is used in the combat order.',
  "/roll: dice for the whole channel, e.g. /roll d20, /roll 2d6+1 or /roll 3d6 + 2.",
  "/combat (game master only): join the voice channel with your players, then /combat start; everyone in it takes part, you do not.",
  "/combat add Goblin_Chief adds an NPC after start (underscore for a space).",
  "/combat next, /combat swap 1 3 and /combat end do the rest.",
  'Game master: the server owner, plus the role set in the plugin setting "Game master role".',
  'The "your turn" notification needs plugin notifications switched on in your client.',
];

export function registerHelp(ctx: PluginContext<GameMasterContract>) {
  ctx.commands.register({
    name: "help-gamemaster",
    description: "Show what this plugin can do and how to start",
    // Only the caller sees the answer; nothing is posted to the channel.
    ephemeral: true,
    executes: async () => HELP_LINES.join("\n"),
  });
}
