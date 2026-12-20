import type { PluginContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";
import { TEXTS, type Language } from "../texts";
import { answerInCallerLanguage, type Languages } from "./language";

export { HELP_LINES, ROLL_EXAMPLES } from "../help-text";

/** The host shows a command's answer as a toast that closes after about four seconds, so the answer is only the essentials. */
export const HELP_SHORT: Record<Language, string> = {
  en: 'Characters and help: "Dragonbane" page in the sidebar. Dice: /db-roll, term = 2d6+1. Game master: join voice with the players, then /db-combat, sub = start.',
  de: "Charaktere und Hilfe: Seite „Dragonbane“ in der Seitenleiste. Würfel: /db-roll, term = 2d6+1. Spielleitung: mit Spielern in Voice, dann /db-combat, sub = start.",
};

export function registerHelp(ctx: PluginContext<GameMasterContract>, languages: Languages) {
  ctx.commands.register({
    name: "help-gamemaster",
    description: TEXTS[languages.server()].server.commands.help,
    // Only the caller sees the answer; nothing is posted to the channel.
    ephemeral: true,
    executes: answerInCallerLanguage(languages, async () => (language) => HELP_SHORT[language]),
  });
}
