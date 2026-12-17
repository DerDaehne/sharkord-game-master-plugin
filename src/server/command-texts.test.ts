import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import type { CombatArgs } from "../contract";
import { roll, ROLL_HELP } from "../dice/dice";
import { registerCharacters } from "./characters";
import { registerCombat } from "./combat";
import { startCombat, swapCards } from "./combat-core";
import { fakeContext } from "./fake-context";
import { HELP_LINES, HELP_SHORT, registerHelp } from "./help";
import { registerRoll } from "./roll";
import { createWriteQueue } from "./write-queue";

// The composer takes a command with arguments only through its form: a typed
// line that a description contains opens the form and drops what was typed.
// So every text describes a command as its name, Enter, then the fields.

const GM_ID = 1;
const GM_ROLE = 5;
const VOICE = 10;
const gmInvoker: TInvokerContext = { userId: GM_ID, source: "chat", locale: "en", channelId: 3, currentVoiceChannelId: VOICE };

async function setup() {
  const users = [
    { id: GM_ID, roleIds: [GM_ROLE], name: "Gamemaster" },
    { id: 2, roleIds: [2], name: "Player" },
  ];
  const fake = fakeContext({ users, gmRole: GM_ROLE, voice: new Map([[VOICE, [GM_ID, 2]]]) });
  const gmRoleId = await registerCharacters(fake.ctx, createWriteQueue());
  registerCombat(fake.ctx, createWriteQueue(), gmRoleId, () => 0);
  registerRoll(fake.ctx, () => 1);
  registerHelp(fake.ctx);
  return { commands: fake.commands, command: (name: string) => fake.commands.get(name)! };
}

/** The message of what `run` throws; a run that does not throw fails the test. */
async function failure(run: () => unknown): Promise<string> {
  try {
    await run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected an error");
}

/** Every text that tells how to use a command, keyed by where it shows; errors by their code. */
async function commandTexts(): Promise<Record<string, string>> {
  const { commands, command } = await setup();
  const combat = (args: CombatArgs) => failure(() => command("combat").executes(gmInvoker, args));
  const combatErrors = [
    await combat({ sub: "fight" }),
    await combat({ sub: "add", who: "Goblin", with: "Chief" }),
    await combat({ sub: "start", who: "Goblin" }),
    await combat({ sub: "next" }),
    await failure(() => startCombat([], () => 0)),
    await failure(() => swapCards(startCombat([{ name: "Orc" }], () => 0), 1, 1)),
  ];
  await command("combat").executes(gmInvoker, { sub: "start" });
  combatErrors.push(await combat({ sub: "start" }), await combat({ sub: "add" }));

  const registered = [...commands.values()].flatMap(({ name, description, args = [] }) => [
    [`${name} description`, description],
    ...args.map((arg) => [`${name} ${arg.name} description`, arg.description]),
  ]);
  return {
    HELP_SHORT,
    ...Object.fromEntries(HELP_LINES.map((line, index) => [`help line ${index + 1}`, line])),
    ROLL_HELP,
    "dice error": await failure(() => roll("0d6", () => 1)),
    "roll error": await failure(() => command("roll").executes(gmInvoker, { term: "d6", extra: "1" })),
    ...Object.fromEntries(registered),
    ...Object.fromEntries(combatErrors.map((message) => [message.slice(0, message.indexOf(":")), message])),
  };
}

test("no command text shows a command name followed by an argument", async () => {
  const texts = await commandTexts();

  expect(Object.keys(texts)).toContain("COMBAT_SAME_NUMBER");
  for (const [where, text] of Object.entries(texts)) {
    expect(`${where}: ${text}`).not.toMatch(/\/(roll|combat)\s+[\w<]/);
  }
});

test("the roll and combat descriptions hold no typed line the composer would match, but keep their search word", async () => {
  const { command } = await setup();

  for (const [name, searchWord] of [["roll", "dice"], ["combat", "initiative"]] as const) {
    const description = command(name).description!.toLowerCase();
    expect(description).not.toContain("/");
    expect(description).not.toContain("e.g.");
    for (const typedLine of ["roll 2d6+1", "roll d20", "combat start", "combat add", "combat swap"]) {
      expect(description).not.toContain(typedLine);
    }
    expect(description).toContain(searchWord);
  }
});

test("the texts name only form fields the commands declare", async () => {
  const { command } = await setup();
  const texts = await commandTexts();
  const fieldsNamed: [where: string, commandName: string, fields: string[]][] = [
    ["HELP_SHORT", "roll", ["term"]],
    ["HELP_SHORT", "combat", ["sub"]],
    ["help line 4", "roll", ["term"]],
    ["help line 5", "combat", ["sub"]],
    ["help line 6", "combat", ["sub", "who"]],
    ["help line 7", "combat", ["sub", "who", "with"]],
    ["ROLL_HELP", "roll", ["term"]],
    ["COMBAT_BAD_SUBCOMMAND", "combat", ["sub", "who", "with"]],
    ["COMBAT_TOO_MANY_WORDS", "combat", ["sub", "who", "with"]],
    ["COMBAT_START_TAKES_NO_NAMES", "combat", ["sub", "who"]],
    ["COMBAT_NOT_RUNNING", "combat", ["sub"]],
    ["COMBAT_RUNNING", "combat", ["sub"]],
    ["COMBAT_BAD_NAME", "combat", ["who"]],
    ["COMBAT_NO_PARTICIPANTS", "combat", ["sub", "who"]],
    ["COMBAT_SAME_NUMBER", "combat", ["who", "with"]],
  ];

  for (const [where, commandName, fields] of fieldsNamed) {
    const declared = command(commandName).args!.map((arg) => arg.name);
    for (const field of fields) {
      const named = new RegExp(`\\b${field}\\b`).test(texts[where] ?? "");
      expect({ where, field, named, declared: declared.includes(field) }).toEqual({ where, field, named: true, declared: true });
    }
  }
});
