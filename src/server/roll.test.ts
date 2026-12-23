import { expect, test } from "bun:test";
import { ChannelPermission, Permission, type PluginContext, type TInvokerContext, type TPluginMessageComponent } from "@sharkord/plugin-sdk";
// The host's limit lives in Sharkord's shared package, which the setup does not link.
import { PLUGIN_MESSAGE_COMPONENTS_MAX_BYTES } from "../../.repos/sharkord/packages/shared/src/plugins/primitives";
import {
  CHARACTER_SCHEMA_VERSION,
  CHECK_ROLL_COMPONENT,
  DICE_ROLL_COMPONENT,
  isNoPush,
  ROLL_NO_PUSH,
  ROLL_PUSH_TAKEN,
  type Character,
  type CharacterView,
  type GameMasterContract,
  type Skill,
  type Weapon,
} from "../contract";
import type { CheckResult } from "../dice/check";
import { DiceNotationError, MAX_DICE, MAX_NOTATION_LENGTH, MAX_SIDES, roll, ROLL_HELP, type RollDie } from "../dice/dice";
import { registerCharacters } from "./characters";
import { cardOf, fakeContext } from "./fake-context";
import { fairDie, registerRoll } from "./roll";
import { createWriteQueue, type WriteQueue } from "./write-queue";

type Handler = (invoker: TInvokerContext, input: unknown) => Promise<unknown>;
type Registered = { name: string; ephemeral?: boolean; executes: Handler };
type Sent = {
  channelId: number;
  content: string;
  options: { parentMessageId?: number; previews?: boolean; components?: TPluginMessageComponent[] };
};

/** Faces 3, 4, 3, 4, ... whatever the sides, so 2d6+1 totals 8. */
function alternatingDie(): RollDie {
  let next = 3;
  return () => {
    const face = next;
    next = next === 3 ? 4 : 3;
    return face;
  };
}

/** Faces in the given order, then 10 for ever. */
function facesDie(...faces: number[]): RollDie {
  return () => faces.shift() ?? 10;
}

const ROLLER = 7;
const GM = 9;
const GM_ROLE = 5;

/** The host as far as rolls depend on it, with the real character actions on slow storage. */
async function freshSetup(userName = "Alice", rollDie: RollDie = alternatingDie()) {
  const users = [
    { id: ROLLER, roleIds: [2], name: userName },
    { id: GM, roleIds: [GM_ROLE], name: "Gwen" },
  ];
  const fake = fakeContext({ users, gmRole: GM_ROLE, slowStorage: true });
  const commands = new Map<string, Registered>();
  const actions = new Map<string, Registered>();
  const sent: Sent[] = [];
  /** what the fake host answers; the caller may write unless a test says otherwise */
  const rights = { global: true, inChannel: true };
  const rightsAsked: unknown[][] = [];
  /** runs while a message is sent: after the dice fell, before a mark is written */
  const whileSending: { run?: () => Promise<unknown> } = {};
  const ctx = {
    ...fake.ctx,
    permissions: {
      userCan: async (...args: unknown[]) => (rightsAsked.push(["userCan", ...args]), rights.global),
      userCanInChannel: async (...args: unknown[]) => (rightsAsked.push(["userCanInChannel", ...args]), rights.inChannel),
    },
    commands: { register: (command: Registered) => commands.set(command.name, command) },
    actions: { register: (action: Registered) => actions.set(action.name, action) },
    messages: {
      send: async (channelId: number, content: string, options: Sent["options"]) => {
        sent.push({ channelId, content, options });
        await whileSending.run?.();
        return { messageId: sent.length };
      },
    },
  } as unknown as PluginContext<GameMasterContract>;
  const queue = createWriteQueue();
  registerRoll(ctx, await registerCharacters(ctx, queue), rollDie);
  const call = (name: string, payload: unknown, invoker: TInvokerContext = inChannel) => actions.get(name)!.executes(invoker, payload);
  /** the roller's first character, so the active one */
  const createCharacter = async (...skills: Skill[]) => (await call("char.create", { name: "Ylva", skills })) as CharacterView;
  const storedCharacter = (id: string) => JSON.parse(fake.stored.get(`char:${id}`)!) as Character;
  /** what storage holds and what was pushed, to compare before and after a roll */
  const traces = () => ({ stored: Object.fromEntries(fake.stored), pushes: fake.pushes.length });
  return { ...fake, commands, actions, sent, rights, rightsAsked, whileSending, queue, call, createCharacter, storedCharacter, traces };
}

const skill = (name: string, value: number, advancement = false): Skill => ({ name, attribute: "AGL", value, trained: false, advancement });
const AWARENESS = skill("Awareness", 9);
const SNEAKING = skill(" Sneaking ", 12);

const BAD_PAYLOAD =
  "ROLL_BAD_PAYLOAD: Expected { kind: 'dice', notation: string }, { kind: 'skill', skillIndex: a whole number from 0, mode?: 'boon' | 'bane' } " +
  "or { kind: 'push', condition: 'exhausted' | 'sickly' | 'dazed' | 'angry' | 'scared' | 'disheartened' } " +
  "or { kind: 'damage', weaponIndex: a whole number from 0, weaponName: string, skillIndex?: a whole number from 0 } " +
  "or { kind: 'deathRoll', mode?: 'boon' | 'bane' } " +
  "or { kind: 'rest', rest: 'round' | 'stretch' | 'shift', condition?: 'exhausted' | 'sickly' | 'dazed' | 'angry' | 'scared' | 'disheartened', tended?: boolean } or { kind: 'takeBack', rollId: string }. " +
  "Send dice notation such as 2d6+1, the position of a skill or a weapon on your active character's sheet, counted from 0, the condition to take for a push, the kind of rest, or the id a roll answered with.";
const NO_CHARACTER = "ROLL_NO_CHARACTER: You have no active character. Choose one in the character sheet.";
const NO_SKILL = "ROLL_NO_SKILL: This skill is no longer on the sheet. Roll again from the updated list.";
const BAD_VALUE = "CHECK_BAD_VALUE: The value must be a whole number from 0 to 20. Fill in value, e.g. 12.";
const BAD_MODE = "CHECK_BAD_MODE: Leave the field mode empty, or fill it with boon or bane.";

const inChannel: TInvokerContext = { userId: 7, source: "chat", locale: "en", channelId: 5 };
const noChannel: TInvokerContext = { userId: 7, source: "api", locale: "en" };

test("the roll command is ephemeral so errors and help stay with the caller", async () => {
  const { commands } = await freshSetup();

  expect(commands.get("roll")?.ephemeral).toBe(true);
});

test("/roll 2d6+1 posts one line with roller, notation and total, and the single dice only in the component", async () => {
  const { commands, sent } = await freshSetup();
  expect(sent).toHaveLength(0);

  await commands.get("roll")!.executes(inChannel, { term: "2d6+1" });

  expect(sent).toHaveLength(1);
  const [message] = sent;
  expect(message!.channelId).toBe(5);
  expect(message!.content).toBe("<p><strong>Alice</strong> rolled 2d6+1 = <strong>8</strong></p>");
  expect(message!.options.parentMessageId).toBeUndefined();
  expect(message!.options.components).toEqual([
    {
      name: DICE_ROLL_COMPONENT,
      props: {
        notation: "2d6+1",
        terms: [
          { kind: "dice", sign: 1, count: 2, sides: 6, rolls: [3, 4] },
          { kind: "modifier", value: 1 },
        ],
        total: 8,
      },
    },
  ]);
});

test("/roll answers the caller with the notation and total", async () => {
  const { commands } = await freshSetup();

  const answer = await commands.get("roll")!.executes(inChannel, { term: "2d6", part2: "+1" });

  expect(answer).toBe("Rolled 2d6+1 = 8");
});

test("the roll arguments after the first say they are optional or to be left empty", async () => {
  const { commands } = await freshSetup();

  const args = (commands.get("roll") as unknown as { args: { name: string; description: string }[] }).args;

  expect(args.map((arg) => arg.name)).toEqual(["term", "part2", "part3", "part4", "extra", "secret"]);
  expect(args[0]!.description).toStartWith("Dice");
  for (const arg of [...args.slice(1, 4), args[5]!]) expect(arg.description).toStartWith("Optional");
  expect(args[4]!.description).toStartWith("Leave empty");
});

test("the roll message is sent without link previews", async () => {
  const { commands, sent } = await freshSetup();

  await commands.get("roll")!.executes(inChannel, { term: "2d6+1" });

  expect(sent[0]!.options.previews).toBe(false);
});

test("the fair die rolls every face from 1 to its sides and nothing else", () => {
  for (const sides of [2, 6]) {
    const faces = new Set(Array.from({ length: 2000 }, () => fairDie(sides)));

    expect([...faces].sort((a, b) => a - b)).toEqual(Array.from({ length: sides }, (_, index) => index + 1));
  }
});

test("/roll in a thread answers in that thread", async () => {
  const { commands, sent } = await freshSetup();

  await commands.get("roll")!.executes({ ...inChannel, parentMessageId: 42 }, { term: "d20" });

  expect(sent[0]!.channelId).toBe(5);
  expect(sent[0]!.options.parentMessageId).toBe(42);
});

test("/roll joins its parts, so 2d6 + 1 rolls 2d6+1", async () => {
  const { commands, sent } = await freshSetup();

  await commands.get("roll")!.executes(inChannel, { term: "2d6", part2: "+", part3: "1" });

  expect(sent[0]!.content).toContain("rolled 2d6+1 = <strong>8</strong>");
});

test("/roll with a subtracted modifier totals it as subtracted", async () => {
  const { commands, sent } = await freshSetup();

  await commands.get("roll")!.executes(inChannel, { term: "3d6-2+1d4" });

  expect(sent[0]!.content).toContain("rolled 3d6-2+1d4 = <strong>12</strong>");
});

test("/roll with invalid notation answers only the caller and posts nothing", async () => {
  const { commands, sent } = await freshSetup();

  const result = commands.get("roll")!.executes(inChannel, { term: "0d6" });

  await expect(result).rejects.toThrow(`Cannot roll 0d6: a term needs at least 1 die. ${ROLL_HELP}`);
  await expect(result).rejects.toBeInstanceOf(DiceNotationError);
  expect(sent).toHaveLength(0);
});

test("/roll with more than four parts answers only the caller and posts nothing", async () => {
  const { commands, sent } = await freshSetup();

  const result = commands.get("roll")!.executes(inChannel, { term: "1", part2: "+", part3: "1", part4: "+", extra: "1" });

  await expect(result).rejects.toThrow(`Cannot roll: a roll has at most four parts. ${ROLL_HELP}`);
  expect(sent).toHaveLength(0);
});

test("the roll action posts the same message as the command into the caller's channel", async () => {
  const fromCommand = await freshSetup();
  const fromAction = await freshSetup();
  const apiCaller: TInvokerContext = { ...inChannel, source: "api" };

  await fromCommand.commands.get("roll")!.executes(inChannel, { term: "2d6+1" });
  await fromAction.actions.get("roll")!.executes(apiCaller, { kind: "dice", notation: "2d6+1" });

  expect(fromAction.sent).toHaveLength(1);
  expect(fromAction.sent[0]!.channelId).toBe(5);
  expect(fromAction.sent).toEqual(fromCommand.sent);
});

test("the roll action ignores any channel in its payload", async () => {
  const { actions, sent } = await freshSetup();

  await actions.get("roll")!.executes(inChannel, { kind: "dice", notation: "d20", channelId: 99 });

  expect(sent.map((message) => message.channelId)).toEqual([5]);
});

test("the roll action without an open channel fails and posts nothing", async () => {
  const { actions, sent } = await freshSetup();

  await expect(actions.get("roll")!.executes(noChannel, { kind: "dice", notation: "2d6+1" })).rejects.toThrow(
    "ROLL_NO_CHANNEL: No channel is open. Open a text channel and roll again.",
  );
  expect(sent).toHaveLength(0);
});

test("the roll action rejects a payload that is not a dice roll", async () => {
  const { actions, sent } = await freshSetup();

  for (const payload of [undefined, null, {}, { kind: "skill", notation: "2d6" }, { kind: "dice", notation: 7 }]) {
    await expect(actions.get("roll")!.executes(inChannel, payload)).rejects.toThrow(BAD_PAYLOAD);
  }
  expect(sent).toHaveLength(0);
});

test("a display name with markup is escaped in the message", async () => {
  const { commands, sent } = await freshSetup("<img src=x onerror=alert(1)>");

  await commands.get("roll")!.executes(inChannel, { term: "d20" });

  expect(sent[0]!.content).toStartWith("<p><strong>&lt;img src=x onerror=alert(1)&gt;</strong> rolled");
});

test("the largest rolls fit the host's size limit for message components", () => {
  const highest: RollDie = (sides) => sides;
  const manyTerms = `-1d${MAX_SIDES}`.repeat(MAX_NOTATION_LENGTH / `-1d${MAX_SIDES}`.length);
  const largest = [roll(`${MAX_DICE}d${MAX_SIDES}`, highest), roll(manyTerms, highest)];

  for (const result of largest) {
    const components = [{ name: DICE_ROLL_COMPONENT, props: result }];
    expect(Buffer.byteLength(JSON.stringify(components))).toBeLessThanOrEqual(PLUGIN_MESSAGE_COMPONENTS_MAX_BYTES);
  }
});

test("the check command is ephemeral and declares value, then an optional mode, both as text, then an optional secret", async () => {
  const { commands } = await freshSetup();

  const command = commands.get("check") as unknown as { ephemeral: boolean; args: { name: string; type: string; required?: boolean }[] };

  expect(command.ephemeral).toBe(true);
  expect(command.args.map(({ name, type, required }) => ({ name, type, required: required === true }))).toEqual([
    { name: "value", type: "string", required: true },
    { name: "mode", type: "string", required: false },
    { name: "secret", type: "boolean", required: false },
  ]);
});

test("/check with value 12 and a boon posts one check card into the caller's thread and answers in plain text", async () => {
  const { commands, sent } = await freshSetup("Alice", facesDie(15, 1));

  const answer = await commands.get("check")!.executes({ ...inChannel, parentMessageId: 42 }, { value: "12", mode: "boon" });

  expect(sent).toEqual([
    {
      channelId: 5,
      content: "<p><strong>Alice</strong> rolled a check against 12 with a boon: 15 and 1, kept 1. <strong>Dragon, a success.</strong></p>",
      options: {
        parentMessageId: 42,
        previews: false,
        components: [{ name: CHECK_ROLL_COMPONENT, props: { value: 12, mode: "boon", rolls: [15, 1], keptIndex: 1, outcome: "dragon" } }],
      },
    },
  ]);
  expect(answer).toBe("Check against 12 with a boon: 15 and 1, kept 1. Dragon, a success.");
});

test("/check reads value and mode around spaces and in any case, and without a mode rolls one die", async () => {
  const cases = [
    [{ value: " 012 ", mode: " BANE " }, [15, 3], "Check against 12 with a bane: 15 and 3, kept 15. Failure."],
    [{ value: "7", mode: "" }, [7], "Check against 7: 7. Success."],
    [{ value: "0" }, [1], "Check against 0: 1. Dragon, a success."],
    [{ value: "20" }, [20], "Check against 20: 20. Demon, a failure."],
  ] as const;

  for (const [args, faces, expected] of cases) {
    const { commands, sent } = await freshSetup("Alice", facesDie(...faces));

    expect(await commands.get("check")!.executes(inChannel, args)).toBe(expected);
    expect(sent.length).toBe(1);
  }
});

test("/check with a value that is no whole number from 0 to 20, or another mode, answers only the caller and posts nothing", async () => {
  const { commands, sent } = await freshSetup();
  const run = (args: Record<string, string | undefined>) => commands.get("check")!.executes(inChannel, args);

  for (const value of ["abc", "-1", "21", "12.5", "+5", "1e1", "0x10", "1 2", "", " ", undefined]) {
    await expect(run({ value, mode: "boon" })).rejects.toThrow(BAD_VALUE);
  }
  for (const mode of ["boonx", "boon bane", "b"]) {
    await expect(run({ value: "12", mode })).rejects.toThrow(BAD_MODE);
  }
  expect(sent).toHaveLength(0);
});

test("the roll action with a skill rolls the stored skill of the caller's active character, posts the command's message under its trimmed name and answers what the card shows", async () => {
  const fromCommand = await freshSetup("Alice", facesDie(15, 3));
  const fromAction = await freshSetup("Alice", facesDie(15, 3));
  await fromAction.createCharacter(AWARENESS, SNEAKING);
  const ignored = { value: 3, label: "Climbing", characterId: "8:00000000-0000-4000-8000-000000000000", channelId: 99 };

  await fromCommand.commands.get("check")!.executes(inChannel, { value: "12", mode: "bane" });
  const answer = (await fromAction.call("roll", { kind: "skill", skillIndex: 1, mode: "bane", ...ignored }, { ...inChannel, source: "api" })) as CheckResult;

  expect(fromAction.sent).toEqual([
    {
      ...fromCommand.sent[0]!,
      content: "<p><strong>Alice</strong> rolled Sneaking against 12 with a bane: 15 and 3, kept 15. <strong>Failure.</strong></p>",
    },
  ]);
  expect(fromCommand.sent[0]!.content).toContain("rolled a check against 12 with a bane");
  expect<unknown>(answer).toEqual({ value: 12, mode: "bane", rolls: [15, 3], keptIndex: 0, outcome: "failure", rollId: expect.any(String) });
  expect(fromAction.sent[0]!.options.components).toEqual([{ name: CHECK_ROLL_COMPONENT, props: cardOf(answer) }]);
});

test("the roll action rolls and marks only the caller's own active character, whatever character or user the payload names", async () => {
  const { call, createCharacter, sent, storedCharacter } = await freshSetup("Alice", facesDie(1));
  const gwens = (await call("char.create", { name: "Brann", skills: [skill("Sneaking", 3)] }, { ...inChannel, userId: GM })) as CharacterView;
  const alices = await createCharacter(skill("Sneaking", 12));

  await call("roll", { kind: "skill", skillIndex: 0, characterId: gwens.id, userId: GM });

  expect(sent.map((message) => message.content)).toEqual(["<p><strong>Alice</strong> rolled Sneaking against 12: 1. <strong>Dragon, a success.</strong></p>"]);
  expect([storedCharacter(alices.id).skills[0]!.advancement, storedCharacter(gwens.id).skills[0]!.advancement]).toEqual([true, false]);
});

test("a skill name of only spaces rolls as a check, and a display name and a skill name with markup are escaped", async () => {
  const { sent, createCharacter, call } = await freshSetup("<img src=x onerror=alert(1)>", facesDie(5, 5));
  await createCharacter(skill("   ", 12), skill("<b>Sneak</b>", 12));

  await call("roll", { kind: "skill", skillIndex: 0 });
  await call("roll", { kind: "skill", skillIndex: 1 });

  expect(sent.map((message) => message.content)).toEqual([
    "<p><strong>&lt;img src=x onerror=alert(1)&gt;</strong> rolled a check against 12: 5. <strong>Success.</strong></p>",
    "<p><strong>&lt;img src=x onerror=alert(1)&gt;</strong> rolled &lt;b&gt;Sneak&lt;/b&gt; against 12: 5. <strong>Success.</strong></p>",
  ]);
});

test("the roll action with a skill but no open channel fails and posts nothing", async () => {
  const { sent, createCharacter, call } = await freshSetup();
  await createCharacter(SNEAKING);

  await expect(call("roll", skillPayload, noChannel)).rejects.toThrow("ROLL_NO_CHANNEL: No channel is open. Open a text channel and roll again.");
  expect(sent).toHaveLength(0);
});

test("the roll action rejects the old check payload and a skill without a whole index from 0 or with another mode, and posts nothing", async () => {
  const { sent, createCharacter, call } = await freshSetup();
  await createCharacter(AWARENESS, SNEAKING);

  for (const payload of [
    { kind: "check", value: 12 },
    { kind: "check", value: 12, mode: "boon", label: "Sneaking" },
    { kind: "skill" },
    { kind: "skill", skillIndex: -1 },
    { kind: "skill", skillIndex: 1.5 },
    { kind: "skill", skillIndex: "1" },
    { kind: "skill", skillIndex: null },
    { kind: "skill", skillIndex: Number.NaN },
    { kind: "skill", skillIndex: 1, mode: "x" },
    { kind: "skill", skillIndex: 1, mode: "Boon" },
  ]) {
    await expect(call("roll", payload)).rejects.toThrow(BAD_PAYLOAD);
  }
  expect(sent).toHaveLength(0);
});

test("the roll action refuses a caller without an active character and an index past the skills, and sends, saves and pushes nothing", async () => {
  const { sent, createCharacter, call, traces } = await freshSetup("Alice", facesDie(1, 1, 1, 1, 1));
  const empty = traces();
  await expect(call("roll", skillPayload)).rejects.toThrow(NO_CHARACTER);
  expect(traces()).toEqual(empty);

  await createCharacter(AWARENESS, SNEAKING);
  const withCharacter = traces();
  for (const skillIndex of [2, 60, 1e9]) await expect(call("roll", { kind: "skill", skillIndex })).rejects.toThrow(NO_SKILL);
  expect(traces()).toEqual(withCharacter);

  await call("char.setActive", { characterId: null });
  const noneActive = traces();
  await expect(call("roll", skillPayload)).rejects.toThrow(NO_CHARACTER);
  expect([traces(), sent.length]).toEqual([noneActive, 0]);
});

test.each([
  ["a dragon", undefined, [1]],
  ["a demon", undefined, [20]],
  ["a kept 1 with a boon beside an unkept 20", "boon", [20, 1]],
  ["a kept 20 with a bane beside an unkept 1", "bane", [1, 20]],
] as const)("%s marks the rolled skill for advancement, leaves the rest as it was and pushes the character to owner and game masters", async (_what, mode, faces) => {
  const { createCharacter, call, storedCharacter, pushes } = await freshSetup("Alice", facesDie(...faces));
  const character = await createCharacter(AWARENESS, SNEAKING, skill("Climbing", 7));
  const before = storedCharacter(character.id);
  const pushed = pushes.length;

  await call("roll", { kind: "skill", skillIndex: 1, ...(mode && { mode }) });

  const marked = { ...before, skills: before.skills.with(1, { ...before.skills[1]!, advancement: true }) };
  expect(storedCharacter(character.id)).toEqual(marked);
  expect(pushes.slice(pushed)).toEqual([{ to: "users", userIds: [ROLLER, GM], data: { type: "character", character: marked, active: true } }]);
});

test.each([
  ["a success", undefined, [5], "success"],
  ["a failure", undefined, [15], "failure"],
  ["an unkept 20 with a boon", "boon", [20, 5], "success"],
  ["an unkept 1 with a bane", "bane", [1, 15], "failure"],
] as const)("%s marks nothing, saves nothing and pushes nothing", async (_what, mode, faces, outcome) => {
  const { createCharacter, call, traces } = await freshSetup("Alice", facesDie(...faces));
  await createCharacter(AWARENESS, SNEAKING);
  const before = traces();

  const answer = (await call("roll", { kind: "skill", skillIndex: 1, ...(mode && { mode }) })) as CheckResult;

  expect([answer.outcome, traces()]).toEqual([outcome, before]);
});

test("a dragon on a skill that is already marked saves and pushes nothing", async () => {
  const { createCharacter, call, traces } = await freshSetup("Alice", facesDie(1));
  await createCharacter(AWARENESS, { ...SNEAKING, advancement: true });
  const before = traces();

  const answer = (await call("roll", { kind: "skill", skillIndex: 1 })) as CheckResult;

  expect([answer.outcome, traces()]).toEqual(["dragon", before]);
});

test("a skill renamed between the roll and the mark stays renamed and unmarked", async () => {
  const { createCharacter, call, storedCharacter, pushes, whileSending } = await freshSetup("Alice", facesDie(20));
  const character = await createCharacter(AWARENESS, SNEAKING);
  const renamed = [AWARENESS, { ...SNEAKING, name: "Climbing" }];
  whileSending.run = () => call("char.update", { characterId: character.id, patch: { skills: renamed } });
  const pushed = pushes.length;

  await call("roll", { kind: "skill", skillIndex: 1 });

  expect(storedCharacter(character.id).skills).toEqual(renamed);
  expect(pushes.slice(pushed).map(({ data }) => data.type)).toEqual(["character"]);
});

test("a change to the skills between the roll and the mark is kept, and the mark is set on top of it", async () => {
  const { createCharacter, call, storedCharacter, whileSending } = await freshSetup("Alice", facesDie(1));
  const character = await createCharacter(AWARENESS, SNEAKING);
  const changed = [{ ...AWARENESS, value: 10 }, { ...SNEAKING, trained: true }];
  whileSending.run = () => call("char.update", { characterId: character.id, patch: { skills: changed } });

  await call("roll", { kind: "skill", skillIndex: 1 });

  expect(storedCharacter(character.id).skills).toEqual([changed[0]!, { ...changed[1]!, advancement: true }]);
});

test("a mark that cannot be saved is logged, and the roll still answers with the card it posted", async () => {
  const { createCharacter, call, sent, stored, errors, whileSending } = await freshSetup("Alice", facesDie(1));
  const character = await createCharacter(SNEAKING);
  whileSending.run = async () => stored.set(`char:${character.id}`, JSON.stringify({ ...character, schemaVersion: CHARACTER_SCHEMA_VERSION + 1 }));

  const answer = (await call("roll", skillPayload)) as CheckResult;

  expect([answer.outcome, sent.length]).toEqual(["dragon", 1]);
  expect(sent[0]!.options.components).toEqual([{ name: CHECK_ROLL_COMPONENT, props: cardOf(answer) }]);
  expect(errors).toEqual([`Could not mark skill 0 of ${character.id} for advancement: This character was saved by a newer plugin version. Update the plugin.`]);
});

test.each([false, true])("/check with value 12 and a 1 or a 20 (secret %p) saves nothing about a character and pushes no character", async (secret) => {
  const { commands, createCharacter, traces, pushes } = await freshSetup("Alice", facesDie(1, 20));
  await createCharacter(skill("Sneaking", 12));
  const before = traces();

  const answers = [
    await commands.get("check")!.executes(inChannel, { value: "12", secret }),
    await commands.get("check")!.executes(inChannel, { value: "12", secret }),
  ];

  expect(answers.map((answer) => (answer as string).match(/(Dragon|Demon)/)?.[1])).toEqual(["Dragon", "Demon"]);
  expect(traces().stored).toEqual(before.stored);
  expect(pushes.slice(before.pushes).filter(({ data }) => data.type === "character")).toEqual([]);
});

const NO_WRITE = "ROLL_NO_WRITE: You cannot write in this channel. Open a channel you can write in and roll again.";
const dicePayload = { kind: "dice", notation: "2d6+1" };
const skillPayload = { kind: "skill", skillIndex: 0 };

test("the roll action asks the host whether the caller may send messages, on the server and in the open channel", async () => {
  const { rightsAsked, createCharacter, call } = await freshSetup();
  await createCharacter(SNEAKING);

  await call("roll", skillPayload);

  expect(rightsAsked).toEqual([
    ["userCan", 7, Permission.SEND_MESSAGES],
    ["userCanInChannel", 7, 5, ChannelPermission.SEND_MESSAGES],
  ]);
});

test.each([
  ["on the server", "global", "dice", dicePayload],
  ["on the server", "global", "skill", skillPayload],
  ["in the channel", "inChannel", "dice", dicePayload],
  ["in the channel", "inChannel", "skill", skillPayload],
] as const)("the roll action refuses a caller who may not write %s (%s, %s) and posts nothing", async (_where, right, _kind, payload) => {
  const { actions, sent, rights, createCharacter } = await freshSetup();
  await createCharacter(SNEAKING);
  rights[right] = false;

  await expect(actions.get("roll")!.executes(inChannel, payload)).rejects.toThrow(NO_WRITE);
  expect(sent).toHaveLength(0);
});

test("the roll action reads the payload, then the channel, then the right to write, then the character, then the skill", async () => {
  const { sent, rights, rightsAsked, createCharacter, call, traces } = await freshSetup();
  rights.global = false;
  rights.inChannel = false;
  const before = traces();
  const pastTheSkills = { kind: "skill", skillIndex: 5 };

  await expect(call("roll", { kind: "skill" }, noChannel)).rejects.toThrow(BAD_PAYLOAD);
  await expect(call("roll", pastTheSkills, noChannel)).rejects.toThrow("ROLL_NO_CHANNEL: ");
  expect(rightsAsked).toEqual([]);
  await expect(call("roll", pastTheSkills)).rejects.toThrow(NO_WRITE);
  rights.global = true;
  rights.inChannel = true;
  await expect(call("roll", pastTheSkills)).rejects.toThrow(NO_CHARACTER);
  expect(traces()).toEqual(before);
  await createCharacter(SNEAKING);
  await expect(call("roll", pastTheSkills)).rejects.toThrow(NO_SKILL);
  expect(sent).toEqual([]);
});

test("the roll and check commands ask no rights: the host checks them before a command runs", async () => {
  const { commands, sent, rights, rightsAsked } = await freshSetup();
  rights.global = false;
  rights.inChannel = false;

  await commands.get("roll")!.executes(inChannel, { term: "d20" });
  await commands.get("check")!.executes(inChannel, { value: "12" });

  expect([sent.length, rightsAsked]).toEqual([2, []]);
});

const pushPayload = (condition: unknown) => ({ kind: "push", condition });
/** the message a call rejects with, or "resolved" */
const refusal = (answer: Promise<unknown>) =>
  answer.then(
    () => "resolved",
    (error: Error) => error.message,
  );
const gmInChannel: TInvokerContext = { ...inChannel, userId: GM };
/** a face above every value in these tests, so the roll fails */
const FAIL = 15;

/**
 * Holds the roller's queue. `queued(n)` resolves once n tasks wait behind the held one, counted on the
 * queue's run, so a test knows a push has taken its roll and waits there; `release` lets them run.
 */
function holdQueue(queue: WriteQueue) {
  let release = () => {};
  const held = queue.run(ROLLER, () => new Promise<void>((resolve) => (release = resolve)));
  const run = queue.run;
  let count = 0;
  const waiting: { n: number; resolve: () => void }[] = [];
  queue.run = ((key: number, task: () => Promise<unknown>) => {
    count++;
    for (const wait of waiting) if (count >= wait.n) wait.resolve();
    return run(key, task);
  }) as typeof run;
  return {
    queued: (n: number) => new Promise<void>((resolve) => (count >= n ? resolve() : waiting.push({ n, resolve }))),
    release: () => {
      release();
      return held;
    },
  };
}

test("the push refusals are whole sentences with their code", () => {
  expect([ROLL_NO_PUSH, ROLL_PUSH_TAKEN]).toEqual([
    "ROLL_NO_PUSH: There is no failed roll to push. Roll a skill first.",
    "ROLL_PUSH_TAKEN: That condition is already active. Choose another one.",
  ]);
});

test("a push after a failure saves the condition and nothing else, pushes the character to owner, game masters and voice channel, and rolls the same check again", async () => {
  const { createCharacter, call, storedCharacter, pushes, sent, voice } = await freshSetup("Alice", facesDie(FAIL, 3, FAIL, 3));
  const character = await createCharacter(AWARENESS, skill("Sneaking", 14));
  voice.set(3, [ROLLER]);
  await call("roll", { kind: "skill", skillIndex: 1, mode: "bane" });
  const before = storedCharacter(character.id);
  const pushed = pushes.length;

  const answer = (await call("roll", pushPayload("dazed"), { ...inChannel, channelId: 6 })) as CheckResult;

  const dazed = { ...before, conditions: { ...before.conditions, dazed: true } };
  expect(storedCharacter(character.id)).toEqual(dazed);
  expect(pushes.slice(pushed)).toEqual([
    { to: "users", userIds: [ROLLER, GM], data: { type: "character", character: dazed, active: true } },
    {
      to: "voice",
      channelId: 3,
      data: { type: "voiceState", userId: ROLLER, state: { characterId: character.id, name: "Ylva", hp: dazed.hp, wp: dazed.wp, conditions: ["dazed"] } },
    },
  ]);
  expect<unknown>(answer).toEqual({ value: 14, mode: "bane", rolls: [FAIL, 3], keptIndex: 0, outcome: "failure", rollId: expect.any(String) });
  expect(sent.at(-1)).toEqual({
    channelId: 6,
    content: "<p><strong>Alice</strong> pushed Sneaking, taking Dazed, against 14 with a bane: 15 and 3, kept 15. <strong>Failure.</strong></p>",
    options: { previews: false, components: [{ name: CHECK_ROLL_COMPONENT, props: cardOf(answer) }] },
  });
});

test("a push of a skill without a name says it pushed a check", async () => {
  const { createCharacter, call, sent } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  await createCharacter(skill("   ", 12));
  await call("roll", skillPayload);

  await call("roll", pushPayload("angry"));

  expect(sent.at(-1)!.content).toBe("<p><strong>Alice</strong> pushed a check, taking Angry, against 12: 15. <strong>Failure.</strong></p>");
});

test("a pushed roll cannot be pushed again, even when it fails", async () => {
  const { createCharacter, call, sent, traces } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  const pushed = (await call("roll", pushPayload("dazed"))) as CheckResult;
  const before = traces();

  expect([pushed.outcome, await refusal(call("roll", pushPayload("angry")))]).toEqual(["failure", ROLL_NO_PUSH]);
  expect([traces(), sent.length]).toEqual([before, 2]);
});

test.each([
  ["a success", 5],
  ["a dragon", 1],
  ["a demon", 20],
])("after %s a push is refused with ROLL_NO_PUSH and sends, saves and pushes nothing", async (_what, face) => {
  const { createCharacter, call, sent, traces } = await freshSetup("Alice", facesDie(face));
  await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  const before = traces();

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe(ROLL_NO_PUSH);
  expect([traces(), sent.length]).toEqual([before, 1]);
});

test("without any roll a push is refused with ROLL_NO_PUSH and sends, saves and pushes nothing", async () => {
  const { createCharacter, call, sent, traces } = await freshSetup();
  await createCharacter(SNEAKING);
  const before = traces();

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe(ROLL_NO_PUSH);
  expect([traces(), sent.length]).toEqual([before, 0]);
});

test.each([
  ["a dice roll", dicePayload],
  ["a successful skill roll", skillPayload],
] as const)("%s after a failed roll replaces it, so a push is refused with ROLL_NO_PUSH", async (_what, payload) => {
  const { createCharacter, call } = await freshSetup("Alice", facesDie(FAIL, 5));
  await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  await call("roll", payload);

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe(ROLL_NO_PUSH);
});

test("a second failed roll replaces the first, so a push rolls the second", async () => {
  const { createCharacter, call, sent } = await freshSetup("Alice", facesDie(FAIL, FAIL, FAIL));
  await createCharacter(AWARENESS, SNEAKING);
  await call("roll", { kind: "skill", skillIndex: 1 });
  await call("roll", { kind: "skill", skillIndex: 0 });

  await call("roll", pushPayload("dazed"));

  expect(sent.at(-1)!.content).toStartWith("<p><strong>Alice</strong> pushed Awareness, taking Dazed, against 9: 15.");
});

test("refused rolls leave a failed roll to push: no right to write, no channel, no such skill, a bad payload", async () => {
  const { createCharacter, call, rights, sent } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  await createCharacter(SNEAKING);
  await call("roll", skillPayload);

  rights.global = false;
  expect(await refusal(call("roll", skillPayload))).toBe(NO_WRITE);
  rights.global = true;
  expect(await refusal(call("roll", skillPayload, noChannel))).toStartWith("ROLL_NO_CHANNEL: ");
  expect(await refusal(call("roll", { kind: "skill", skillIndex: 4 }))).toBe(NO_SKILL);
  expect(await refusal(call("roll", { kind: "skill", skillIndex: -1 }))).toBe(BAD_PAYLOAD);

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe("resolved");
  expect(sent.at(-1)!.content).toContain("pushed Sneaking, taking Dazed");
});

test("/check and /roll between a failed roll and its push leave the roll to push", async () => {
  const { commands, createCharacter, call, sent } = await freshSetup("Alice", facesDie(FAIL, 5, 1, 1, FAIL));
  await createCharacter(SNEAKING);
  await call("roll", skillPayload);

  await commands.get("check")!.executes(inChannel, { value: "12" });
  await commands.get("roll")!.executes(inChannel, { term: "2d6" });
  await commands.get("check")!.executes(inChannel, { value: "12", secret: true });

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe("resolved");
  expect(sent.at(-1)!.content).toContain("pushed Sneaking, taking Dazed");
});

test("another user cannot push the roller's failed roll: the game master is refused with ROLL_NO_PUSH, and the roller still can push", async () => {
  const { createCharacter, call, sent, traces } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  const before = traces();

  expect(await refusal(call("roll", pushPayload("dazed"), gmInChannel))).toBe(ROLL_NO_PUSH);
  expect([traces(), sent.length]).toEqual([before, 1]);
  expect(await refusal(call("roll", pushPayload("dazed")))).toBe("resolved");
});

test("the condition goes to the character who rolled, even after another one became active", async () => {
  const { createCharacter, call, storedCharacter } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  const ylva = await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  const brann = (await call("char.create", { name: "Brann", skills: [SNEAKING] })) as CharacterView;
  await call("char.setActive", { characterId: brann.id });

  await call("roll", pushPayload("scared"));

  expect([storedCharacter(ylva.id).conditions.scared, storedCharacter(brann.id).conditions.scared]).toEqual([true, false]);
});

test("a push of a condition that is already active is refused with ROLL_PUSH_TAKEN, saves nothing and leaves the roll to push with another one", async () => {
  const { createCharacter, call, sent, traces, storedCharacter } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  const character = await createCharacter(SNEAKING);
  await call("char.update", { characterId: character.id, patch: { conditions: { dazed: true } } });
  await call("roll", skillPayload);
  const before = traces();

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe(ROLL_PUSH_TAKEN);
  expect([traces(), sent.length]).toEqual([before, 1]);

  expect(await refusal(call("roll", pushPayload("angry")))).toBe("resolved");
  const { dazed, angry } = storedCharacter(character.id).conditions;
  expect([dazed, angry, sent.length]).toEqual([true, true, 2]);
});

test("a push with anything but one of the six conditions is refused with ROLL_BAD_PAYLOAD naming the push, and leaves the roll to push", async () => {
  const { createCharacter, call, sent, traces } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  const before = traces();

  expect(BAD_PAYLOAD).toContain("{ kind: 'push', condition: ");
  for (const condition of ["toString", "constructor", "__proto__", "hasOwnProperty", "valueOf", "Dazed", "", 5, null, undefined]) {
    expect(await refusal(call("roll", pushPayload(condition)))).toBe(BAD_PAYLOAD);
  }
  expect([traces(), sent.length]).toEqual([before, 1]);
  expect(await refusal(call("roll", pushPayload("dazed")))).toBe("resolved");
});

test("a push reads the payload, then the channel, then the right to write, then the failed roll; refusals before the roll leave it to push", async () => {
  const { createCharacter, call, rights, rightsAsked, sent } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  await createCharacter(SNEAKING);
  rights.global = false;

  expect(await refusal(call("roll", pushPayload("toString"), noChannel))).toBe(BAD_PAYLOAD);
  expect(await refusal(call("roll", pushPayload("dazed"), noChannel))).toStartWith("ROLL_NO_CHANNEL: ");
  expect(rightsAsked).toEqual([]);
  expect(await refusal(call("roll", pushPayload("dazed")))).toBe(NO_WRITE);
  rights.global = true;
  expect(await refusal(call("roll", pushPayload("dazed")))).toBe(ROLL_NO_PUSH);

  await call("roll", skillPayload);
  rights.inChannel = false;
  expect(await refusal(call("roll", pushPayload("dazed")))).toBe(NO_WRITE);
  expect(await refusal(call("roll", pushPayload("dazed"), noChannel))).toStartWith("ROLL_NO_CHANNEL: ");
  rights.inChannel = true;
  expect(await refusal(call("roll", pushPayload("dazed")))).toBe("resolved");
  expect(sent.length).toBe(2);
});

test("two pushes at the same time post one card and save one condition, and the second is refused with ROLL_NO_PUSH", async () => {
  const { createCharacter, call, sent, storedCharacter } = await freshSetup("Alice", facesDie(FAIL, FAIL, FAIL));
  const character = await createCharacter(SNEAKING);
  await call("roll", skillPayload);

  const answers = await Promise.all([refusal(call("roll", pushPayload("dazed"))), refusal(call("roll", pushPayload("angry")))]);

  const { dazed, angry } = storedCharacter(character.id).conditions;
  expect([answers, sent.length, dazed, angry]).toEqual([["resolved", ROLL_NO_PUSH], 2, true, false]);
});

test("a condition already active does not put the roll back over a newer failed roll, which is the one a push takes next", async () => {
  const { createCharacter, call, queue, sent } = await freshSetup("Alice", facesDie(FAIL, FAIL, FAIL));
  const character = await createCharacter(AWARENESS, SNEAKING);
  // Not the skills' own condition, so each roll stays one die.
  await call("char.update", { characterId: character.id, patch: { conditions: { scared: true } } });
  await call("roll", { kind: "skill", skillIndex: 1 });
  const hold = holdQueue(queue);
  const taken = refusal(call("roll", pushPayload("scared")));
  await hold.queued(1);
  await call("roll", { kind: "skill", skillIndex: 0 });
  await hold.release();

  expect(await taken).toBe(ROLL_PUSH_TAKEN);
  await call("roll", pushPayload("angry"));
  expect(sent.at(-1)!.content).toStartWith("<p><strong>Alice</strong> pushed Awareness, taking Angry, against 9: 15.");
});

test.each([
  ["a successful skill roll", skillPayload],
  ["a dice roll", dicePayload],
] as const)("%s made while a refused push waits leaves nothing to push: the older roll is not put back", async (_what, payload) => {
  const { createCharacter, call, queue } = await freshSetup("Alice", facesDie(FAIL, 5, 5, 5));
  const character = await createCharacter(SNEAKING);
  await call("char.update", { characterId: character.id, patch: { conditions: { dazed: true } } });
  await call("roll", skillPayload);
  const hold = holdQueue(queue);
  const taken = refusal(call("roll", pushPayload("dazed")));
  await hold.queued(1);
  await call("roll", payload);
  await hold.release();

  expect(await taken).toBe(ROLL_PUSH_TAKEN);
  expect(await refusal(call("roll", pushPayload("angry")))).toBe(ROLL_NO_PUSH);
});

test("a push for a character deleted since the roll is refused with ROLL_NO_CHARACTER, sends nothing and uses the roll up", async () => {
  const { createCharacter, call, sent } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  const character = await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  await call("char.delete", { characterId: character.id });

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe(NO_CHARACTER);
  await createCharacter(SNEAKING);
  expect([await refusal(call("roll", pushPayload("dazed"))), sent.length]).toEqual([ROLL_NO_PUSH, 1]);
});

test("a push whose character can no longer be read is refused with that sentence and uses the roll up", async () => {
  const { createCharacter, call, stored, sent } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  const character = await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  const saved = stored.get(`char:${character.id}`)!;
  stored.set(`char:${character.id}`, JSON.stringify({ ...JSON.parse(saved), schemaVersion: CHARACTER_SCHEMA_VERSION + 1 }));

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe("This character was saved by a newer plugin version. Update the plugin.");
  stored.set(`char:${character.id}`, saved);
  expect([await refusal(call("roll", pushPayload("dazed"))), sent.length]).toEqual([ROLL_NO_PUSH, 1]);
});

test("a card that cannot be sent after the push leaves the condition saved and the roll used up", async () => {
  const { createCharacter, call, storedCharacter, whileSending } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  const character = await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  whileSending.run = async () => {
    throw new Error("Channel not found.");
  };

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe("Channel not found.");
  whileSending.run = undefined;
  expect([storedCharacter(character.id).conditions.dazed, await refusal(call("roll", pushPayload("angry")))]).toEqual([true, ROLL_NO_PUSH]);
});

test.each([
  ["dragon", 1],
  ["demon", 20],
])("a pushed %s marks the skill that was rolled for advancement", async (_what, face) => {
  const { createCharacter, call, storedCharacter } = await freshSetup("Alice", facesDie(FAIL, face));
  const character = await createCharacter(AWARENESS, SNEAKING, skill("Climbing", 7));
  await call("roll", { kind: "skill", skillIndex: 1 });
  const before = storedCharacter(character.id);

  const answer = (await call("roll", pushPayload("sickly"))) as CheckResult;

  expect(answer.rolls).toEqual([face]);
  expect(storedCharacter(character.id)).toEqual({
    ...before,
    conditions: { ...before.conditions, sickly: true },
    skills: before.skills.with(1, { ...before.skills[1]!, advancement: true }),
  });
});

test("a pushed dragon keeps the changes saved while its card was sent: the mark is built from the fresh record", async () => {
  const { createCharacter, call, storedCharacter, whileSending } = await freshSetup("Alice", facesDie(FAIL, 1));
  const character = await createCharacter(AWARENESS, SNEAKING);
  await call("roll", { kind: "skill", skillIndex: 1 });
  const awareness = { ...AWARENESS, value: 10 };
  const sneaking = { ...SNEAKING, trained: true };
  whileSending.run = () => call("char.update", { characterId: character.id, patch: { skills: [awareness, sneaking], conditions: { angry: true } } });

  await call("roll", pushPayload("dazed"));

  const stored = storedCharacter(character.id);
  expect([stored.skills, stored.conditions.dazed, stored.conditions.angry]).toEqual([
    [awareness, { ...sneaking, advancement: true }],
    true,
    true,
  ]);
});

test("a pushed dragon on a skill renamed since the roll rolls the old check and marks nothing", async () => {
  const { createCharacter, call, storedCharacter, sent } = await freshSetup("Alice", facesDie(FAIL, 1));
  const character = await createCharacter(AWARENESS, SNEAKING);
  await call("roll", { kind: "skill", skillIndex: 1 });
  const renamed = [AWARENESS, { ...SNEAKING, name: "Climbing", value: 3 }];
  await call("char.update", { characterId: character.id, patch: { skills: renamed } });

  await call("roll", pushPayload("dazed"));

  expect(sent.at(-1)!.content).toStartWith("<p><strong>Alice</strong> pushed Sneaking, taking Dazed, against 12: 1.");
  expect(storedCharacter(character.id).skills).toEqual(renamed);
});

test("a mark that cannot be saved after a pushed dragon is logged, and the push still answers with the card it posted", async () => {
  const { createCharacter, call, sent, stored, errors, whileSending } = await freshSetup("Alice", facesDie(FAIL, 1));
  const character = await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  whileSending.run = async () => stored.set(`char:${character.id}`, JSON.stringify({ ...character, schemaVersion: CHARACTER_SCHEMA_VERSION + 1 }));

  const answer = (await call("roll", pushPayload("dazed"))) as CheckResult;

  expect([answer.outcome, sent.length]).toEqual(["dragon", 2]);
  expect(sent[1]!.options.components).toEqual([{ name: CHECK_ROLL_COMPONENT, props: cardOf(answer) }]);
  expect(errors).toEqual([`Could not mark skill 0 of ${character.id} for advancement: This character was saved by a newer plugin version. Update the plugin.`]);
});

test("a push writes only the roller's own rolled character, whatever character or user the payload names", async () => {
  const { createCharacter, call, storedCharacter } = await freshSetup("Alice", facesDie(FAIL, FAIL, FAIL));
  const own = await createCharacter(SNEAKING);
  const gms = (await call("char.create", { name: "Gwen's", skills: [SNEAKING] }, gmInChannel)) as CharacterView;
  await call("roll", skillPayload, gmInChannel);
  await call("roll", skillPayload);

  await call("roll", { kind: "push", condition: "dazed", characterId: gms.id, userId: GM });

  expect([storedCharacter(own.id).conditions.dazed, storedCharacter(gms.id).conditions.dazed]).toEqual([true, false]);
  expect(await refusal(call("roll", pushPayload("angry")))).toBe(ROLL_NO_PUSH);
  expect(await refusal(call("roll", pushPayload("scared"), gmInChannel))).toBe("resolved");
});

test("a pushed dragon marks the character who rolled, even after another one became active", async () => {
  const { createCharacter, call, storedCharacter } = await freshSetup("Alice", facesDie(FAIL, 1));
  const ylva = await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  const brann = (await call("char.create", { name: "Brann", skills: [SNEAKING] })) as CharacterView;
  await call("char.setActive", { characterId: brann.id });

  await call("roll", pushPayload("scared"));

  expect([storedCharacter(ylva.id).skills[0]!.advancement, storedCharacter(brann.id).skills[0]!.advancement]).toEqual([true, false]);
});

test("a dice roll refused for its notation leaves the failed roll to push", async () => {
  const { createCharacter, call } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  await createCharacter(SNEAKING);
  await call("roll", skillPayload);

  expect(await refusal(call("roll", { kind: "dice", notation: "2x" }))).not.toBe("resolved");
  expect(await refusal(call("roll", pushPayload("dazed")))).toBe("resolved");
});

test("a skill roll whose card cannot be sent leaves the earlier failed roll to push", async () => {
  const { createCharacter, call, whileSending, sent } = await freshSetup("Alice", facesDie(FAIL, 5, FAIL));
  await createCharacter(AWARENESS, SNEAKING);
  await call("roll", { kind: "skill", skillIndex: 1 });
  whileSending.run = async () => {
    throw new Error("Channel not found.");
  };
  expect(await refusal(call("roll", { kind: "skill", skillIndex: 0 }))).toBe("Channel not found.");
  whileSending.run = undefined;

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe("resolved");
  expect(sent.at(-1)!.content).toStartWith("<p><strong>Alice</strong> pushed Sneaking, taking Dazed, against 12: 15.");
});

test("a failed roll made while a push is on its way is still there to push afterwards", async () => {
  const { createCharacter, call, queue, sent } = await freshSetup("Alice", facesDie(FAIL, FAIL, FAIL, FAIL));
  await createCharacter(AWARENESS, SNEAKING);
  await call("roll", { kind: "skill", skillIndex: 1 });
  const hold = holdQueue(queue);
  const pushed = refusal(call("roll", pushPayload("dazed")));
  await hold.queued(1);
  await call("roll", { kind: "skill", skillIndex: 0 });
  await hold.release();

  expect(await pushed).toBe("resolved");
  expect(await refusal(call("roll", pushPayload("angry")))).toBe("resolved");
  expect(sent.at(-1)!.content).toStartWith("<p><strong>Alice</strong> pushed Awareness, taking Angry, against 9: 15.");
});

test("a change saved while the push waits for the queue is kept beside the condition: the condition lands on the fresh record", async () => {
  const { createCharacter, call, queue, storedCharacter } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  const character = await createCharacter(SNEAKING);
  await call("roll", skillPayload);
  const hold = holdQueue(queue);
  const update = call("char.update", { characterId: character.id, patch: { conditions: { angry: true } } });
  const pushed = refusal(call("roll", pushPayload("dazed")));
  await hold.queued(2);
  await Promise.all([hold.release(), update]);

  expect(await pushed).toBe("resolved");
  const { angry, dazed } = storedCharacter(character.id).conditions;
  expect([angry, dazed]).toEqual([true, true]);
});

test("a roll action registered again, as on a reload, has no failed roll to push", async () => {
  const first = await freshSetup("Alice", facesDie(FAIL));
  await first.createCharacter(SNEAKING);
  await first.call("roll", skillPayload);
  const second = await freshSetup("Alice", facesDie(FAIL));
  await second.createCharacter(SNEAKING);

  expect(await refusal(second.call("roll", pushPayload("dazed")))).toBe(ROLL_NO_PUSH);
});

test("a newer failed roll pushed while a refused push waits keeps the older roll from coming back", async () => {
  const { createCharacter, call, queue } = await freshSetup("Alice", facesDie(FAIL, FAIL, FAIL, FAIL));
  const character = await createCharacter(AWARENESS, SNEAKING);
  await call("char.update", { characterId: character.id, patch: { conditions: { dazed: true } } });
  await call("roll", { kind: "skill", skillIndex: 1 });
  const hold = holdQueue(queue);
  const taken = refusal(call("roll", pushPayload("dazed")));
  await hold.queued(1);
  await call("roll", { kind: "skill", skillIndex: 0 });
  const pushed = refusal(call("roll", pushPayload("angry")));
  await hold.queued(2);
  await hold.release();

  expect([await taken, await pushed]).toEqual([ROLL_PUSH_TAKEN, "resolved"]);
  expect(await refusal(call("roll", pushPayload("scared")))).toBe(ROLL_NO_PUSH);
});

test("a German caller whose push is refused with ROLL_PUSH_TAKEN in German can still push the roll with another condition", async () => {
  const { createCharacter, call, userData, storedCharacter } = await freshSetup("Alice", facesDie(FAIL, FAIL));
  userData.set(ROLLER, { language: "de" });
  const character = await createCharacter(SNEAKING);
  await call("char.update", { characterId: character.id, patch: { conditions: { dazed: true } } });
  await call("roll", skillPayload);

  expect(await refusal(call("roll", pushPayload("dazed")))).toBe("ROLL_PUSH_TAKEN: Dieser Zustand ist schon aktiv. Wähle einen anderen.");
  expect(await refusal(call("roll", pushPayload("angry")))).toBe("resolved");
  expect(storedCharacter(character.id).conditions.angry).toBe(true);
});

test("the roll action refuses a German caller in German with the English code in front, and the sheet still knows ROLL_NO_PUSH", async () => {
  const refusals = async (language: string) => {
    const { createCharacter, call, rights, userData } = await freshSetup("Alice", facesDie(FAIL));
    userData.set(ROLLER, { language });
    const found = {
      payload: await refusal(call("roll", { kind: "roll" })),
      channel: await refusal(call("roll", skillPayload, noChannel)),
      character: await refusal(call("roll", skillPayload)),
      push: await refusal(call("roll", pushPayload("dazed"))),
      skill: "",
      write: "",
    };
    await createCharacter();
    found.skill = await refusal(call("roll", skillPayload));
    rights.global = false;
    found.write = await refusal(call("roll", skillPayload));
    return found;
  };
  const english = await refusals("en");

  const german = await refusals("de");

  expect(english).toEqual({
    payload: BAD_PAYLOAD,
    channel: "ROLL_NO_CHANNEL: No channel is open. Open a text channel and roll again.",
    character: NO_CHARACTER,
    push: ROLL_NO_PUSH,
    skill: NO_SKILL,
    write: "ROLL_NO_WRITE: You cannot write in this channel. Open a channel you can write in and roll again.",
  });
  const code = (message: string) => message.slice(0, message.indexOf(": "));
  for (const [what, text] of Object.entries(german)) {
    const englishText = english[what as keyof typeof english];
    expect({ what, code: code(text), differs: text !== englishText }).toEqual({ what, code: code(englishText), differs: true });
  }
  expect(german.push).toBe("ROLL_NO_PUSH: Es gibt keinen misslungenen Wurf zum Strapazieren. Würfle zuerst eine Fertigkeit.");
  expect(german.payload).toStartWith("ROLL_BAD_PAYLOAD: Erwartet { kind: 'dice', notation: string }, { kind: 'skill', skillIndex: eine ganze Zahl ab 0, mode?: ");
  expect(german.payload).toContain("{ kind: 'deathRoll', mode?: 'boon' | 'bane' }");
  expect([isNoPush(german.push), isNoPush(english.push), isNoPush(german.skill)]).toEqual([true, true, false]);
});

const weapon = (name: string, damage: string, features = ""): Weapon => ({ name, grip: "1h", range: "2", damage, durability: 9, features });
const BROADSWORD = weapon("Breitschwert", "2W8");
const CROSSBOW = weapon("Light Crossbow", "2d6");
const BLADE = weapon(" Family <b>blade</b> ", "D8+1");
const NO_ROLL = weapon("Club", "2W6+SB");
const damagePayload = (weaponIndex: number, { name }: Weapon, more: object = {}) => ({ kind: "damage", weaponIndex, weaponName: name, ...more });
const NO_WEAPON = "ROLL_NO_WEAPON: This weapon is no longer at its place on the sheet. Roll again from the updated list.";

/** the roller plays a character with these four weapons, a bonus of d6 on STR and d4 on AGL, and Sneaking, Swords and Bows */
async function armedSetup(rollDie: RollDie = alternatingDie()) {
  const setup = await freshSetup("Alice", rollDie);
  await setup.call("char.create", {
    name: "Ylva",
    weapons: [BROADSWORD, CROSSBOW, BLADE, NO_ROLL],
    damageBonus: { STR: "d6", AGL: "d4" },
    skills: [SNEAKING, skill("Swords", 9), skill("Bögen", 11)],
  });
  return setup;
}

test("a damage roll rolls the stored weapon with the stored bonus, names the weapon in the channel, answers what the card shows and saves nothing", async () => {
  const { call, sent, traces } = await armedSetup();
  const before = traces();

  const answer = await call("roll", damagePayload(0, BROADSWORD));

  const result = {
    notation: "2d8+d6",
    terms: [
      { kind: "dice", sign: 1, count: 2, sides: 8, rolls: [3, 4] },
      { kind: "dice", sign: 1, count: 1, sides: 6, rolls: [3] },
    ],
    total: 10,
  };
  expect(answer).toEqual({ ...result, rollId: expect.any(String) });
  expect(sent).toEqual([
    {
      channelId: 5,
      content: "<p><strong>Alice</strong> rolled damage with Breitschwert: 2d8+d6 = <strong>10</strong></p>",
      options: { parentMessageId: undefined, previews: false, components: [{ name: DICE_ROLL_COMPONENT, props: result }] },
    },
  ]);
  expect(traces()).toEqual(before);
});

test("a damage roll ignores a notation, a damage, a bonus and a character the payload brings, and a skill for a weapon the catalog knows", async () => {
  const { call, sent } = await armedSetup();
  const forged = { notation: "100d1000", damage: "9d20", bonus: "d6", damageBonus: { STR: "d6" }, characterId: "9:x", userId: GM, channelId: 99, skillIndex: 2 };

  await call("roll", damagePayload(0, BROADSWORD, forged));
  await call("roll", damagePayload(1, CROSSBOW, forged));

  expect(sent.map(({ channelId, content }) => [channelId, content])).toEqual([
    [5, "<p><strong>Alice</strong> rolled damage with Breitschwert: 2d8+d6 = <strong>10</strong></p>"],
    [5, "<p><strong>Alice</strong> rolled damage with Light Crossbow: 2d6 = <strong>7</strong></p>"],
  ]);
});

test("a weapon the catalog does not know gets the bonus of the picked weapon skill's attribute, none without one, and its name is trimmed and escaped", async () => {
  const { call, sent } = await armedSetup(() => 2);

  for (const more of [{}, { skillIndex: 1 }, { skillIndex: 2 }]) await call("roll", damagePayload(2, BLADE, more));

  const named = "<p><strong>Alice</strong> rolled damage with Family &lt;b&gt;blade&lt;/b&gt;: ";
  expect(sent.map(({ content }) => content)).toEqual([
    `${named}d8+1 = <strong>3</strong></p>`,
    `${named}d8+1+d6 = <strong>5</strong></p>`,
    `${named}d8+1+d4 = <strong>5</strong></p>`,
  ]);
});

test("on a server set to German the damage message is German, and a weapon without a name is one", async () => {
  const { call, sent, settings } = await freshSetup();
  settings.language = "de";
  const nameless = weapon(" ", "W6");
  await call("char.create", { name: "Ylva", weapons: [BROADSWORD, nameless] });

  await call("roll", damagePayload(0, BROADSWORD));
  await call("roll", damagePayload(1, nameless));

  expect(sent.map(({ content }) => content)).toEqual([
    "<p><strong>Alice</strong> würfelt Schaden mit Breitschwert: 2d8 = <strong>7</strong></p>",
    "<p><strong>Alice</strong> würfelt Schaden mit einer Waffe: d6 = <strong>3</strong></p>",
  ]);
});

test.each([
  ["another weapon's name", damagePayload(0, CROSSBOW), NO_WEAPON],
  ["the name without its spaces", damagePayload(2, { ...BLADE, name: BLADE.name.trim() }), NO_WEAPON],
  ["an index past the weapons", damagePayload(4, BROADSWORD), NO_WEAPON],
  ["a damage that is no roll", damagePayload(3, NO_ROLL), "ROLL_NO_DAMAGE: The damage of this weapon is not dice notation. Change it on the Dragonbane page, e.g. to 2d8 or 2d8+1."],
  ["a skill past the sheet's for an own weapon", damagePayload(2, BLADE, { skillIndex: 3 }), NO_SKILL],
  ["a skill that is no weapon skill for an own weapon", damagePayload(2, BLADE, { skillIndex: 0 }), NO_SKILL],
  ["no weapon name", { kind: "damage", weaponIndex: 0 }, BAD_PAYLOAD],
  ["no index", { kind: "damage", weaponName: BROADSWORD.name }, BAD_PAYLOAD],
  ["an index below 0", damagePayload(-1, BROADSWORD), BAD_PAYLOAD],
  ["an index that is no whole number", damagePayload(0.5, BROADSWORD), BAD_PAYLOAD],
  ["a skill index as text", damagePayload(0, BROADSWORD, { skillIndex: "1" }), BAD_PAYLOAD],
])("a damage roll with %s is refused, rolls no die and sends, saves and pushes nothing", async (_what, payload, expected) => {
  let rolled = 0;
  const { call, sent, traces } = await armedSetup(() => ++rolled);
  const before = traces();

  expect(await refusal(call("roll", payload))).toBe(expected);

  expect([traces(), sent.length, rolled]).toEqual([before, 0, 0]);
});

test("a damage roll without an active character, an open channel or the right to write there is refused and sends nothing", async () => {
  const { call, sent, rights } = await armedSetup();
  const payload = damagePayload(0, BROADSWORD);

  expect(await refusal(call("roll", payload, gmInChannel))).toBe(NO_CHARACTER);
  expect(await refusal(call("roll", payload, noChannel))).toStartWith("ROLL_NO_CHANNEL: ");
  rights.inChannel = false;
  expect(await refusal(call("roll", payload))).toBe(NO_WRITE);
  rights.inChannel = true;
  rights.global = false;
  expect(await refusal(call("roll", payload))).toBe(NO_WRITE);
  expect(sent).toEqual([]);
});

test("a damage roll ends the offer to push, a refused one leaves it", async () => {
  const { call, sent } = await armedSetup(facesDie(FAIL, 10, FAIL));
  await call("roll", { kind: "skill", skillIndex: 0 });
  expect(await refusal(call("roll", damagePayload(3, NO_ROLL)))).toStartWith("ROLL_NO_DAMAGE: ");
  await call("roll", pushPayload("dazed"));

  await call("roll", { kind: "skill", skillIndex: 0 });
  await call("roll", damagePayload(0, BROADSWORD));

  expect(await refusal(call("roll", pushPayload("angry")))).toBe(ROLL_NO_PUSH);
  expect(sent.length).toBe(4);
});

/** Rolls 2d6+1, a check of 12 with a boon, a failed Sneaking roll and its push, as `caller` on a server set to `server`. */
async function rollEverything(server: string, caller: string) {
  const setup = await freshSetup("Alice", facesDie(3, 4, 15, 1, FAIL, 10));
  setup.settings.language = server;
  setup.userData.set(ROLLER, { language: caller });
  await setup.createCharacter(SNEAKING);
  const answers = [
    await setup.commands.get("roll")!.executes(inChannel, { term: "2d6+1" }),
    await setup.commands.get("check")!.executes(inChannel, { value: "12", mode: "boon" }),
  ];
  await setup.call("roll", skillPayload);
  await setup.call("roll", pushPayload("dazed"));
  const props = setup.sent.map(({ options }) => options.components);
  return { texts: setup.sent.map(({ content }) => content), answers, props };
}

test("on a server set to German the channel reads German for an English caller, who gets the answers in English", async () => {
  const german = await rollEverything("de", "en");

  expect(german.texts).toEqual([
    "<p><strong>Alice</strong> würfelt 2d6+1 = <strong>8</strong></p>",
    "<p><strong>Alice</strong> würfelt eine Probe gegen 12 mit Vorteil: 15 und 1, behalten 1. <strong>Drache, ein Erfolg.</strong></p>",
    "<p><strong>Alice</strong> würfelt Sneaking gegen 12: 15. <strong>Fehlschlag.</strong></p>",
    "<p><strong>Alice</strong> strapaziert Sneaking, Zustand Benommen, gegen 12: 10. <strong>Erfolg.</strong></p>",
  ]);
  expect(german.answers).toEqual(["Rolled 2d6+1 = 8", "Check against 12 with a boon: 15 and 1, kept 1. Dragon, a success."]);
});

test("on a server set to English the channel reads English for a German caller, and the cards are the same in both", async () => {
  const english = await rollEverything("en", "de");
  const german = await rollEverything("de", "en");

  expect(english.texts).toEqual([
    "<p><strong>Alice</strong> rolled 2d6+1 = <strong>8</strong></p>",
    "<p><strong>Alice</strong> rolled a check against 12 with a boon: 15 and 1, kept 1. <strong>Dragon, a success.</strong></p>",
    "<p><strong>Alice</strong> rolled Sneaking against 12: 15. <strong>Failure.</strong></p>",
    "<p><strong>Alice</strong> pushed Sneaking, taking Dazed, against 12: 10. <strong>Success.</strong></p>",
  ]);
  expect(english.answers[0]).toBe("Gewürfelt: 2d6+1 = 8");
  expect(german.props).toEqual(english.props);
  expect(english.props.length).toBe(4);
});

test("a change of the server's language holds for the next message without a reload", async () => {
  const { commands, sent, settings } = await freshSetup();
  await commands.get("roll")!.executes(inChannel, { term: "d6" });

  settings.language = "de";
  await commands.get("roll")!.executes(inChannel, { term: "d6" });

  expect(sent.map(({ content }) => content)).toEqual([
    "<p><strong>Alice</strong> rolled d6 = <strong>3</strong></p>",
    "<p><strong>Alice</strong> würfelt d6 = <strong>4</strong></p>",
  ]);
});

test("a successful update and roll read no user data; only a text for the caller does", async () => {
  const { createCharacter, call, reads } = await freshSetup("Alice", facesDie(FAIL, 3));
  const character = await createCharacter(SNEAKING);

  await call("char.update", { characterId: character.id, patch: { hp: { current: 5 } } });
  await call("roll", skillPayload);
  await call("roll", pushPayload("dazed"));
  await call("roll", { kind: "dice", notation: "2d6" });
  expect(reads.userData).toBe(0);

  await refusal(call("roll", pushPayload("angry")));
  expect(reads.userData).toBe(1);
});
