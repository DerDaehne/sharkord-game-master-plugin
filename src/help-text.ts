// The introduction text, shared by the server (the /help-gamemaster command) and the
// client (the Help area on the Dragonbane page); this file must stay free of imports.

/** What a roll example is typed as; its parts are joined without spaces, as the roll command does. */
export const ROLL_EXAMPLES = ["d20", "2d6+1", "3d6 + 2"];

/**
 * The full introduction, one sentence per entry, for a place that can show it at length.
 * Add a sentence when a feature lands.
 */
export const HELP_LINES = [
  "Game master helper for pen and paper sessions.",
  'Page "Dragonbane": create a character, set it as active, edit or delete it; its name is used in the combat order.',
  `/roll: dice for the whole channel, e.g. ${ROLL_EXAMPLES.map((example) => `/roll ${example}`).join(", ")}.`,
  "/combat (game master only): join the voice channel with your players, then /combat start; everyone in it takes part, you do not.",
  "/combat add Goblin_Chief adds an NPC after start (underscore for a space).",
  "/combat next, /combat swap 1 3 and /combat end do the rest.",
  'Game master: the server owner, plus the role set in the plugin setting "Game master role".',
  'The "your turn" notification needs plugin notifications switched on in your client.',
];
