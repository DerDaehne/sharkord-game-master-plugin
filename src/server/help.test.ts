import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { roll } from "../dice/dice";
import { fakeContext } from "./fake-context";
import { HELP_LINES, HELP_SHORT, registerHelp, ROLL_EXAMPLES } from "./help";

const invoker: TInvokerContext = { userId: 4, source: "chat", locale: "en", channelId: 3 };
const SHORT_LIMIT = 160;

function setup() {
  const fake = fakeContext({ users: [{ id: 4, roleIds: [2] }], gmRole: 5 });
  registerHelp(fake.ctx);
  const help = fake.commands.get("help-gamemaster")!;
  return { fake, help, run: () => help.executes(invoker, undefined) };
}

test("help-gamemaster is ephemeral and takes no arguments", () => {
  const { help } = setup();

  expect(help.ephemeral).toBe(true);
  expect((help as { args?: unknown }).args).toBeUndefined();
});

test("help-gamemaster describes itself so the composer shows what it does", () => {
  const { help } = setup();

  expect((help as { description?: string }).description).toMatch(/plugin/);
});

test("help-gamemaster answers any plugin user with the short text and posts nothing", async () => {
  const { fake, run } = setup();

  const answer = await run();

  expect(answer).toBe(HELP_SHORT);
  expect(fake.messages.size).toBe(0);
  expect(fake.pushes).toEqual([]);
  expect(fake.stored.size).toBe(0);
});

test("the short answer fits the host's four-second toast and names the page, roll with term and combat with sub", () => {
  expect(HELP_SHORT.length).toBeLessThanOrEqual(SHORT_LIMIT);
  expect(HELP_SHORT).toBe(
    'Characters and help: "Dragonbane" page in the sidebar. Dice: /db-roll, term = 2d6+1. Game master: join voice with the players, then /db-combat, sub = start.',
  );
});

test("the full text explains the form, the page, roll with term, check with value and mode, combat with sub, who and with, the help command, the game master role, notifications, the voice sheet, its skill rolls, the advancement mark and the push", () => {
  expect(HELP_LINES).toEqual([
    "Game master helper for pen and paper sessions.",
    "Commands open a small form: type the command, press Enter, fill in the fields and send.",
    'Page "Dragonbane": create a character, set it as active, edit or delete it; its name is used in the combat order.',
    "/db-roll: dice for the whole channel; in the field term type e.g. d20, 2d6+1 or 3d6 + 2.",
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
  ]);
});

test("the fan notice stays the last line, so later help sentences go in front of it", () => {
  expect(HELP_LINES.at(-1)).toBe(
    "Unofficial fan project: not affiliated with or endorsed by Free League Publishing; Dragonbane is a trademark of Free League Publishing, named here only to say which game this plugin supports.",
  );
});

test("every roll example is in the roll line and rolls once typed into the term field", () => {
  const rollLine = HELP_LINES.find((line) => line.startsWith("/db-roll:"))!;

  expect(ROLL_EXAMPLES).toContain("3d6 + 2");
  for (const example of ROLL_EXAMPLES) {
    expect(rollLine).toContain(example);
    expect(() => roll(example, () => 1)).not.toThrow();
  }
});

test("the server's help lines are the shared module's, which imports nothing", async () => {
  const shared = await import("../help-text");

  expect(HELP_LINES === shared.HELP_LINES && ROLL_EXAMPLES === shared.ROLL_EXAMPLES).toBe(true);
  expect(await Bun.file(new URL("../help-text.ts", import.meta.url)).text()).not.toMatch(/^\s*import\b|\bfrom\s*["']/m);
});

test("the short answer points to the Help area of the page", () => {
  expect(HELP_SHORT).toMatch(/help.*"Dragonbane" page/);
});

test("the short roll example is valid dice notation", () => {
  expect(() => roll(HELP_SHORT.match(/term = (\S+?)\./)![1]!, () => 1)).not.toThrow();
});
