import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { errorField } from "../client/character-list";
import { sampleCharacter } from "../client/sample-character";
import { ROLL_HELP } from "../dice/dice";
import type { Language } from "../texts";
import { registerCharacters } from "./characters";
import { registerCombat } from "./combat";
import { MAX_PARTICIPANTS } from "./combat-core";
import { fakeContext } from "./fake-context";
import { PLUGIN_PERMISSIONS } from "./rights";
import { HELP_LINES, HELP_SHORT, registerHelp } from "./help";
import { registerRoll } from "./roll";
import { createWriteQueue } from "./write-queue";

// The composer takes a command with arguments only through its form: a typed
// line that a description contains opens the form and drops what was typed.
// So every text describes a command as its name, Enter, then the fields.

const GM_ID = 1;
const PLAYER_ID = 2;
const GM_ROLE = 5;
const VOICE = 10;
/** a voice channel the host has no runtime for, so nobody is in it */
const EMPTY_VOICE = 99;
const gmInvoker: TInvokerContext = { userId: GM_ID, source: "chat", locale: "en", channelId: 3, currentVoiceChannelId: VOICE };

async function setup() {
  const users = [
    { id: GM_ID, roleIds: [GM_ROLE], name: "Gamemaster" },
    { id: PLAYER_ID, roleIds: [2], name: "Player" },
  ];
  const fake = fakeContext({ users, gmRole: GM_ROLE, voice: new Map([[VOICE, [GM_ID, PLAYER_ID]]]) });
  fake.ctx.permissions.register(PLUGIN_PERMISSIONS);
  const characters = await registerCharacters(fake.ctx, createWriteQueue());
  registerCombat(fake.ctx, createWriteQueue(), characters, () => 0);
  registerRoll(fake.ctx, characters, () => 1);
  registerHelp(fake.ctx, characters.languages);
  return { fake, commands: fake.commands, command: (name: string) => fake.commands.get(name)! };
}

/** Matches a command name (any case, as the composer compares) followed by an argument in typed form. */
function inlineArgument(names: string[]): RegExp {
  return new RegExp(`/(${names.join("|")})\\s+[\\w<]`, "i");
}

/** The old names, which a text must not show: a chat line starting with one would run as a command. */
const OLD_NAME = /\/(roll|combat)\b/i;

/** The message of what `run` throws; a run that does not throw fails the test. */
async function failure(run: () => unknown): Promise<string> {
  try {
    await run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected an error");
}

/** Every refusal of the commands, keyed by its code or, without one, by its cause, as callers who chose `language` get it. */
async function commandErrors(language: Language): Promise<Record<string, string>> {
  const { fake, command } = await setup();
  for (const userId of [GM_ID, PLAYER_ID]) fake.userData.set(userId, { language });
  const run = (name: string, args: object, invoker: Partial<TInvokerContext> = {}) =>
    failure(() => command(name).executes({ ...gmInvoker, ...invoker }, args));
  const coded = [
    await run("db-combat", { sub: "fight" }),
    await run("db-combat", { sub: "add", who: "Goblin", with: "Chief" }),
    await run("db-combat", { sub: "start", who: "Goblin" }),
    await run("db-combat", { sub: "next" }),
    await run("db-combat", { sub: "start" }, { userId: PLAYER_ID }),
    await run("db-combat", { sub: "start" }, { channelId: undefined }),
    await run("db-combat", { sub: "start" }, { parentMessageId: 4 }),
    await run("db-combat", { sub: "start" }, { currentVoiceChannelId: undefined }),
    await run("db-combat", { sub: "start" }, { currentVoiceChannelId: EMPTY_VOICE }),
  ];
  await command("db-combat").executes(gmInvoker, { sub: "start" });
  coded.push(
    await run("db-combat", { sub: "start" }),
    await run("db-combat", { sub: "add" }),
    await run("db-combat", { sub: "swap", who: "1", with: "1" }),
    await run("db-combat", { sub: "swap", who: "1", with: "9" }),
  );
  // The player started with the combat; nine more fill every card.
  for (let added = 1; added < MAX_PARTICIPANTS; added++) await command("db-combat").executes(gmInvoker, { sub: "add", who: `Orc_${added}` });
  coded.push(await run("db-combat", { sub: "add", who: "Orc_10" }));
  coded.push(await run("db-check", { value: "abc" }), await run("db-check", { value: "12", mode: "boonx" }));
  coded.push(await run("db-roll", { term: "d6" }, { channelId: undefined }));
  return {
    ...Object.fromEntries(coded.map((message) => [message.slice(0, message.indexOf(":")), message])),
    "dice error": await run("db-roll", { term: "0d6" }),
    "no dice notation": await run("db-roll", { term: "abc" }),
    "nothing to roll": await run("db-roll", { term: " " }),
    "roll error": await run("db-roll", { term: "d6", extra: "1" }),
  };
}

/** Every text that tells how to use a command, keyed by where it shows; errors by their code. */
async function commandTexts(): Promise<Record<string, string>> {
  const { commands } = await setup();

  const registered = [...commands.values()].flatMap(({ name, description, args = [] }) => [
    [`${name} description`, description],
    ...args.map((arg) => [`${name} ${arg.name} description`, arg.description]),
  ]);
  return {
    HELP_SHORT: HELP_SHORT.en,
    "de HELP_SHORT": HELP_SHORT.de,
    ...Object.fromEntries(HELP_LINES.en.map((line, index) => [`help line ${index + 1}`, line])),
    ...Object.fromEntries(HELP_LINES.de.map((line, index) => [`de help line ${index + 1}`, line])),
    ROLL_HELP,
    ...Object.fromEntries(registered),
    ...(await commandErrors("en")),
  };
}

test("no command text shows a command name followed by an argument", async () => {
  const texts = await commandTexts();
  const { commands } = await setup();
  const withFields = [...commands.values()].filter(({ args }) => args?.length).map(({ name }) => name);
  const inline = inlineArgument(withFields);
  expect(withFields.sort()).toEqual(["db-check", "db-combat", "db-roll"]);

  expect(Object.keys(texts)).toContain("COMBAT_SAME_NUMBER");
  expect(Object.keys(texts)).toContain("CHECK_BAD_MODE");
  expect(Object.keys(texts).filter((where) => where.startsWith("de help line")).length).toBe(HELP_LINES.en.length);
  for (const [where, text] of Object.entries(texts)) {
    expect(`${where}: ${text}`).not.toMatch(inline);
    expect(`${where}: ${text}`).not.toMatch(OLD_NAME);
  }
});

test("the guard flags a typed command line in any case, and spares a name followed by punctuation", () => {
  const inline = inlineArgument(["db-roll", "db-combat"]);

  for (const planted of ["/DB-ROLL d20", "/db-roll 2d6", "/Db-Combat start", "/db-roll <term>"]) {
    expect(inline.test(planted)).toBe(true);
  }
  for (const old of ["/ROLL d20", "/roll", "/Combat start"]) expect(OLD_NAME.test(old)).toBe(true);
  expect(inline.test("/db-roll: dice for the channel")).toBe(false);
});

test("every registered command name holds a hyphen, so no chat line starts with it", async () => {
  const { commands } = await setup();

  expect([...commands.keys()].sort()).toEqual(["db-check", "db-combat", "db-roll", "help-gamemaster"]);
  for (const name of commands.keys()) expect(name).toContain("-");
});

test("the roll and combat commands stay findable by typing roll or combat", async () => {
  const { commands } = await setup();

  expect(commands.has("roll")).toBe(false);
  expect(commands.has("combat")).toBe(false);
  expect([...commands.keys()].filter((name) => name.includes("roll"))).toEqual(["db-roll"]);
  expect([...commands.keys()].filter((name) => name.includes("combat"))).toEqual(["db-combat"]);
});

test("the check command stays findable by typing check", async () => {
  const { commands } = await setup();

  expect(commands.has("check")).toBe(false);
  expect([...commands.keys()].filter((name) => name.includes("check"))).toEqual(["db-check"]);
});

test("typing secret finds the roll and the check command", async () => {
  const { commands } = await setup();

  expect([...commands.values()].filter(({ description }) => description?.toLowerCase().includes("secret")).map(({ name }) => name).sort()).toEqual([
    "db-check",
    "db-roll",
  ]);
});

test("the roll, check and combat descriptions hold no typed line the composer would match, but keep their search word", async () => {
  const { command } = await setup();

  for (const [name, searchWord] of [["db-roll", "dice"], ["db-check", "check"], ["db-combat", "initiative"]] as const) {
    const description = command(name).description!.toLowerCase();
    expect(description).not.toContain("/");
    expect(description).not.toContain("e.g.");
    for (const typedLine of [
      "roll 2d6+1",
      "roll d20",
      "check 12",
      "combat start",
      "combat add",
      "combat swap",
      "db-roll d20",
      "db-check 12",
      "db-combat start",
    ]) {
      expect(description).not.toContain(typedLine);
    }
    expect(description).toContain(searchWord);
  }
});

test("the texts name only form fields the commands declare", async () => {
  const { command } = await setup();
  const texts = await commandTexts();
  const fieldsNamed: [where: string, commandName: string, fields: string[]][] = [
    ["HELP_SHORT", "db-roll", ["term"]],
    ["HELP_SHORT", "db-combat", ["sub"]],
    ["de HELP_SHORT", "db-roll", ["term"]],
    ["de HELP_SHORT", "db-combat", ["sub"]],
    ["help line 4", "db-roll", ["term"]],
    ["help line 5", "db-check", ["value", "mode"]],
    ["help line 6", "db-roll", ["secret"]],
    ["help line 6", "db-check", ["secret"]],
    ["help line 7", "db-combat", ["sub"]],
    ["help line 8", "db-combat", ["sub", "who"]],
    ["help line 9", "db-combat", ["sub", "who", "with"]],
    ["de help line 4", "db-roll", ["term"]],
    ["de help line 5", "db-check", ["value", "mode"]],
    ["de help line 6", "db-roll", ["secret"]],
    ["de help line 6", "db-check", ["secret"]],
    ["de help line 7", "db-combat", ["sub"]],
    ["de help line 8", "db-combat", ["sub", "who"]],
    ["de help line 9", "db-combat", ["sub", "who", "with"]],
    ["ROLL_HELP", "db-roll", ["term"]],
    ["CHECK_BAD_VALUE", "db-check", ["value"]],
    ["CHECK_BAD_MODE", "db-check", ["mode"]],
    ["COMBAT_BAD_SUBCOMMAND", "db-combat", ["sub", "who", "with"]],
    ["COMBAT_TOO_MANY_WORDS", "db-combat", ["sub", "who", "with"]],
    ["COMBAT_START_TAKES_NO_NAMES", "db-combat", ["sub", "who"]],
    ["COMBAT_NOT_RUNNING", "db-combat", ["sub"]],
    ["COMBAT_RUNNING", "db-combat", ["sub"]],
    ["COMBAT_BAD_NAME", "db-combat", ["who"]],
    ["COMBAT_NO_PARTICIPANTS", "db-combat", ["sub", "who"]],
    ["COMBAT_SAME_NUMBER", "db-combat", ["who", "with"]],
  ];

  for (const [where, commandName, fields] of fieldsNamed) {
    const declared = command(commandName).args!.map((arg) => arg.name);
    for (const field of fields) {
      const named = new RegExp(`\\b${field}\\b`).test(texts[where] ?? "");
      expect({ where, field, named, declared: declared.includes(field) }).toEqual({ where, field, named: true, declared: true });
    }
  }
});

/** What stands before the first ": " as the client reads a field's path: a code, a path or nothing. */
const head = (text: string) => /^([\w.[\]]+): /.exec(text)?.[1] ?? "";

test("a German caller gets every command refusal with the English code in front, a German sentence after it, and none sorted to a field", async () => {
  const english = await commandErrors("en");
  const german = await commandErrors("de");
  expect(Object.keys(english).sort()).toEqual([
    "CHECK_BAD_MODE",
    "CHECK_BAD_VALUE",
    "COMBAT_BAD_NAME",
    "COMBAT_BAD_NUMBER",
    "COMBAT_BAD_SUBCOMMAND",
    "COMBAT_IN_THREAD",
    "COMBAT_NOT_GM",
    "COMBAT_NOT_IN_VOICE",
    "COMBAT_NOT_RUNNING",
    "COMBAT_NO_CHANNEL",
    "COMBAT_NO_PARTICIPANTS",
    "COMBAT_RUNNING",
    "COMBAT_SAME_NUMBER",
    "COMBAT_START_TAKES_NO_NAMES",
    "COMBAT_TOO_MANY",
    "COMBAT_TOO_MANY_WORDS",
    "ROLL_NO_CHANNEL",
    "dice error",
    "no dice notation",
    "nothing to roll",
    "roll error",
  ]);
  expect(Object.keys(german)).toEqual(Object.keys(english));

  for (const [where, text] of Object.entries(german)) {
    const englishText = english[where]!;
    expect({ where, head: head(text), differs: text !== englishText, field: errorField(text, sampleCharacter()) }).toEqual({
      where,
      head: head(englishText),
      differs: true,
      field: undefined,
    });
  }
  expect(german.CHECK_BAD_VALUE).toBe("CHECK_BAD_VALUE: Der Wert muss eine ganze Zahl von 0 bis 20 sein. Fülle value aus, z. B. 12.");
  expect(german["dice error"]).toBe(
    "Kann 0d6 nicht würfeln: ein Term braucht mindestens 1 Würfel. Beispiel für das Feld term: 2d6+1 (höchstens 100 Würfel, d2 bis d1000, Modifikatoren bis 1000)",
  );
});

test("an English caller still gets the command refusals word for word as before", async () => {
  const english = await commandErrors("en");

  expect([english.COMBAT_NOT_GM, english.CHECK_BAD_MODE, english["roll error"]]).toEqual([
    "COMBAT_NOT_GM: Only the game master controls the combat.",
    "CHECK_BAD_MODE: Leave the field mode empty, or fill it with boon or bane.",
    `Cannot roll: a roll has at most four parts. ${ROLL_HELP}`,
  ]);
});
