// The introduction text, shared by the server (the /help-gamemaster command) and the
// client (the Help area on the Dragonbane page); this file must stay free of imports.

/** What a roll example is typed as into the term field; spaces are ignored. */
export const ROLL_EXAMPLES = ["d20", "2d6+1", "3d6 + 2"];

/**
 * The full introduction, one sentence per entry, for a place that can show it at length.
 * Add a sentence when a feature lands. A command is described the way the composer always
 * accepts it: its name, Enter, then the form fields; never as name and arguments in one line.
 */
export const HELP_LINES = [
  "Game master helper for pen and paper sessions.",
  "Commands open a small form: type the command, press Enter, fill in the fields and send.",
  'Page "Dragonbane": create a character, set it as active, edit or delete it; its name is used in the combat order.',
  `/db-roll: dice for the whole channel; in the field term type e.g. ${ROLL_EXAMPLES.slice(0, -1).join(", ")} or ${ROLL_EXAMPLES.at(-1)}.`,
  "/db-check: a check for the whole channel; type the skill value in the field value and, if you have one, boon or bane in mode.",
  'Secret roll (/db-roll, /db-check): set secret = Yes; only you and the game master see the result, nothing is posted, and the game master finds it under "Secret rolls" in the top bar.',
  "/db-combat (game master only): join the voice channel with your players, then type /db-combat, set sub to start; everyone in it takes part, you do not.",
  "sub = add and who = Goblin_Chief adds an NPC after start (underscore for a space).",
  "sub = next, swap (who = 1, with = 3) and end do the rest.",
  "/help-gamemaster shows a short reminder; press Enter twice (choose, then send).",
  'Game master: the server owner, plus the role set in the plugin setting "Game master role".',
  'The "your turn" notification needs plugin notifications switched on in your client.',
  "In a voice channel, the character sheet button at the bottom of the left sidebar, beside camera and screen share, opens your active character: HP, WP and conditions change with one click.",
  "In the sheet, Roll beside a skill rolls a check into the channel you have open; choose Boon or Bane first if one applies; a Dragon or Demon marks the skill for advancement.",
  "After a failed roll in the sheet, Push rolls it once more and gives your character a condition you choose.",
  "Unofficial fan project: not affiliated with or endorsed by Free League Publishing; Dragonbane is a trademark of Free League Publishing, named here only to say which game this plugin supports.",
];
