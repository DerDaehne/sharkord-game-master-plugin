import { expect, test } from "bun:test";
import { ChannelPermission, Permission, type PluginContext, type TInvokerContext, type TPluginMessageComponent } from "@sharkord/plugin-sdk";
// The host's limit lives in Sharkord's shared package, which the setup does not link.
import { PLUGIN_MESSAGE_COMPONENTS_MAX_BYTES } from "../../.repos/sharkord/packages/shared/src/plugins/primitives";
import { CHECK_ROLL_COMPONENT, DICE_ROLL_COMPONENT, type GameMasterContract } from "../contract";
import { DiceNotationError, MAX_DICE, MAX_NOTATION_LENGTH, MAX_SIDES, roll, ROLL_HELP, type RollDie } from "../dice/dice";
import { fairDie, registerRoll } from "./roll";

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

function freshSetup(userName = "Alice", rollDie: RollDie = alternatingDie()) {
  const commands = new Map<string, Registered>();
  const actions = new Map<string, Registered>();
  const sent: Sent[] = [];
  /** what the fake host answers; the caller may write unless a test says otherwise */
  const rights = { global: true, inChannel: true };
  const rightsAsked: unknown[][] = [];
  const ctx = {
    permissions: {
      userCan: async (...args: unknown[]) => (rightsAsked.push(["userCan", ...args]), rights.global),
      userCanInChannel: async (...args: unknown[]) => (rightsAsked.push(["userCanInChannel", ...args]), rights.inChannel),
    },
    commands: { register: (command: Registered) => commands.set(command.name, command) },
    actions: { register: (action: Registered) => actions.set(action.name, action) },
    users: { get: async (userId: number) => (userId === 7 ? { id: 7, name: userName } : undefined) },
    messages: {
      send: async (channelId: number, content: string, options: Sent["options"]) => {
        sent.push({ channelId, content, options });
        return { messageId: sent.length };
      },
    },
  } as unknown as PluginContext<GameMasterContract>;
  registerRoll(ctx, () => 0, rollDie);
  return { commands, actions, sent, rights, rightsAsked };
}

const BAD_PAYLOAD =
  "ROLL_BAD_PAYLOAD: Expected { kind: 'dice', notation: string } or { kind: 'check', value: 0 to 20, mode?: 'boon' | 'bane', label?: 1 to 40 characters }. " +
  "Send dice notation such as 2d6+1, or a check value such as 12.";
const BAD_VALUE = "CHECK_BAD_VALUE: The value must be a whole number from 0 to 20. Fill in value, e.g. 12.";
const BAD_MODE = "CHECK_BAD_MODE: Leave the field mode empty, or fill it with boon or bane.";

const inChannel: TInvokerContext = { userId: 7, source: "chat", locale: "en", channelId: 5 };

test("the roll command is ephemeral so errors and help stay with the caller", () => {
  const { commands } = freshSetup();

  expect(commands.get("db-roll")?.ephemeral).toBe(true);
});

test("/db-roll 2d6+1 posts one line with roller, notation and total, and the single dice only in the component", async () => {
  const { commands, sent } = freshSetup();
  expect(sent).toHaveLength(0);

  await commands.get("db-roll")!.executes(inChannel, { term: "2d6+1" });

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

test("/db-roll answers the caller with the notation and total", async () => {
  const { commands } = freshSetup();

  const answer = await commands.get("db-roll")!.executes(inChannel, { term: "2d6", part2: "+1" });

  expect(answer).toBe("Rolled 2d6+1 = 8");
});

test("the roll arguments after the first say they are optional or to be left empty", () => {
  const { commands } = freshSetup();

  const args = (commands.get("db-roll") as unknown as { args: { name: string; description: string }[] }).args;

  expect(args.map((arg) => arg.name)).toEqual(["term", "part2", "part3", "part4", "extra", "secret"]);
  expect(args[0]!.description).toStartWith("Dice");
  for (const arg of [...args.slice(1, 4), args[5]!]) expect(arg.description).toStartWith("Optional");
  expect(args[4]!.description).toStartWith("Leave empty");
});

test("the roll message is sent without link previews", async () => {
  const { commands, sent } = freshSetup();

  await commands.get("db-roll")!.executes(inChannel, { term: "2d6+1" });

  expect(sent[0]!.options.previews).toBe(false);
});

test("the fair die rolls every face from 1 to its sides and nothing else", () => {
  for (const sides of [2, 6]) {
    const faces = new Set(Array.from({ length: 2000 }, () => fairDie(sides)));

    expect([...faces].sort((a, b) => a - b)).toEqual(Array.from({ length: sides }, (_, index) => index + 1));
  }
});

test("/db-roll in a thread answers in that thread", async () => {
  const { commands, sent } = freshSetup();

  await commands.get("db-roll")!.executes({ ...inChannel, parentMessageId: 42 }, { term: "d20" });

  expect(sent[0]!.channelId).toBe(5);
  expect(sent[0]!.options.parentMessageId).toBe(42);
});

test("/db-roll joins its parts, so 2d6 + 1 rolls 2d6+1", async () => {
  const { commands, sent } = freshSetup();

  await commands.get("db-roll")!.executes(inChannel, { term: "2d6", part2: "+", part3: "1" });

  expect(sent[0]!.content).toContain("rolled 2d6+1 = <strong>8</strong>");
});

test("/db-roll with a subtracted modifier totals it as subtracted", async () => {
  const { commands, sent } = freshSetup();

  await commands.get("db-roll")!.executes(inChannel, { term: "3d6-2+1d4" });

  expect(sent[0]!.content).toContain("rolled 3d6-2+1d4 = <strong>12</strong>");
});

test("/db-roll with invalid notation answers only the caller and posts nothing", async () => {
  const { commands, sent } = freshSetup();

  const result = commands.get("db-roll")!.executes(inChannel, { term: "0d6" });

  await expect(result).rejects.toThrow(`Cannot roll 0d6: a term needs at least 1 die. ${ROLL_HELP}`);
  await expect(result).rejects.toBeInstanceOf(DiceNotationError);
  expect(sent).toHaveLength(0);
});

test("/db-roll with more than four parts answers only the caller and posts nothing", async () => {
  const { commands, sent } = freshSetup();

  const result = commands.get("db-roll")!.executes(inChannel, { term: "1", part2: "+", part3: "1", part4: "+", extra: "1" });

  await expect(result).rejects.toThrow(`Cannot roll: a roll has at most four parts. ${ROLL_HELP}`);
  expect(sent).toHaveLength(0);
});

test("the roll action posts the same message as the command into the caller's channel", async () => {
  const fromCommand = freshSetup();
  const fromAction = freshSetup();
  const apiCaller: TInvokerContext = { ...inChannel, source: "api" };

  await fromCommand.commands.get("db-roll")!.executes(inChannel, { term: "2d6+1" });
  await fromAction.actions.get("roll")!.executes(apiCaller, { kind: "dice", notation: "2d6+1" });

  expect(fromAction.sent).toHaveLength(1);
  expect(fromAction.sent[0]!.channelId).toBe(5);
  expect(fromAction.sent).toEqual(fromCommand.sent);
});

test("the roll action ignores any channel in its payload", async () => {
  const { actions, sent } = freshSetup();

  await actions.get("roll")!.executes(inChannel, { kind: "dice", notation: "d20", channelId: 99 });

  expect(sent.map((message) => message.channelId)).toEqual([5]);
});

test("the roll action without an open channel fails and posts nothing", async () => {
  const { actions, sent } = freshSetup();
  const noChannel: TInvokerContext = { userId: 7, source: "api", locale: "en" };

  await expect(actions.get("roll")!.executes(noChannel, { kind: "dice", notation: "2d6+1" })).rejects.toThrow(
    "ROLL_NO_CHANNEL: No channel is open. Open a text channel and roll again.",
  );
  expect(sent).toHaveLength(0);
});

test("the roll action rejects a payload that is not a dice roll", async () => {
  const { actions, sent } = freshSetup();

  for (const payload of [undefined, null, {}, { kind: "check", notation: "2d6" }, { kind: "dice", notation: 7 }]) {
    await expect(actions.get("roll")!.executes(inChannel, payload)).rejects.toThrow(BAD_PAYLOAD);
  }
  expect(sent).toHaveLength(0);
});

test("a display name with markup is escaped in the message", async () => {
  const { commands, sent } = freshSetup("<img src=x onerror=alert(1)>");

  await commands.get("db-roll")!.executes(inChannel, { term: "d20" });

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

test("the check command is ephemeral and declares value, then an optional mode, both as text, then an optional secret", () => {
  const { commands } = freshSetup();

  const command = commands.get("db-check") as unknown as { ephemeral: boolean; args: { name: string; type: string; required?: boolean }[] };

  expect(command.ephemeral).toBe(true);
  expect(command.args.map(({ name, type, required }) => ({ name, type, required: required === true }))).toEqual([
    { name: "value", type: "string", required: true },
    { name: "mode", type: "string", required: false },
    { name: "secret", type: "boolean", required: false },
  ]);
});

test("/db-check with value 12 and a boon posts one check card into the caller's thread and answers in plain text", async () => {
  const { commands, sent } = freshSetup("Alice", facesDie(15, 1));

  const answer = await commands.get("db-check")!.executes({ ...inChannel, parentMessageId: 42 }, { value: "12", mode: "boon" });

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

test("/db-check reads value and mode around spaces and in any case, and without a mode rolls one die", async () => {
  const cases = [
    [{ value: " 012 ", mode: " BANE " }, [15, 3], "Check against 12 with a bane: 15 and 3, kept 15. Failure."],
    [{ value: "7", mode: "" }, [7], "Check against 7: 7. Success."],
    [{ value: "0" }, [1], "Check against 0: 1. Dragon, a success."],
    [{ value: "20" }, [20], "Check against 20: 20. Demon, a failure."],
  ] as const;

  for (const [args, faces, expected] of cases) {
    const { commands, sent } = freshSetup("Alice", facesDie(...faces));

    expect(await commands.get("db-check")!.executes(inChannel, args)).toBe(expected);
    expect(sent.length).toBe(1);
  }
});

test("/db-check with a value that is no whole number from 0 to 20, or another mode, answers only the caller and posts nothing", async () => {
  const { commands, sent } = freshSetup();
  const run = (args: Record<string, string | undefined>) => commands.get("db-check")!.executes(inChannel, args);

  for (const value of ["abc", "-1", "21", "12.5", "+5", "1e1", "0x10", "1 2", "", " ", undefined]) {
    await expect(run({ value, mode: "boon" })).rejects.toThrow(BAD_VALUE);
  }
  for (const mode of ["boonx", "boon bane", "b"]) {
    await expect(run({ value: "12", mode })).rejects.toThrow(BAD_MODE);
  }
  expect(sent).toHaveLength(0);
});

test("the roll action with a check posts the command's message with the label in place of a check", async () => {
  const fromCommand = freshSetup("Alice", facesDie(15, 3));
  const fromAction = freshSetup("Alice", facesDie(15, 3));

  await fromCommand.commands.get("db-check")!.executes(inChannel, { value: "12", mode: "bane" });
  await fromAction.actions.get("roll")!.executes({ ...inChannel, source: "api" }, { kind: "check", value: 12, mode: "bane", label: " Sneaking ", channelId: 99 });

  expect(fromAction.sent).toEqual([
    {
      ...fromCommand.sent[0]!,
      content: "<p><strong>Alice</strong> rolled Sneaking against 12 with a bane: 15 and 3, kept 15. <strong>Failure.</strong></p>",
    },
  ]);
  expect(fromCommand.sent[0]!.content).toContain("rolled a check against 12 with a bane");
});

test("the roll action posts a check with a label of 40 characters, and one without a label", async () => {
  const { actions, sent } = freshSetup();

  await actions.get("roll")!.executes(inChannel, { kind: "check", value: 0, label: "x".repeat(40) });
  await actions.get("roll")!.executes(inChannel, { kind: "check", value: 20 });

  expect(sent.map((message) => message.content.match(/rolled (.+) against/)![1])).toEqual(["x".repeat(40), "a check"]);
});

test("the roll action with a check but no open channel fails and posts nothing", async () => {
  const { actions, sent } = freshSetup();

  await expect(actions.get("roll")!.executes({ userId: 7, source: "api", locale: "en" }, { kind: "check", value: 12 })).rejects.toThrow(
    "ROLL_NO_CHANNEL: No channel is open. Open a text channel and roll again.",
  );
  expect(sent).toHaveLength(0);
});

test("the roll action rejects a check without a valid value, mode or label and posts nothing", async () => {
  const { actions, sent } = freshSetup();

  for (const payload of [
    { kind: "check" },
    { kind: "check", value: 21 },
    { kind: "check", value: -1 },
    { kind: "check", value: 12.5 },
    { kind: "check", value: "12" },
    { kind: "check", value: 12, mode: "x" },
    { kind: "check", value: 12, mode: "Boon" },
    { kind: "check", value: 12, label: "" },
    { kind: "check", value: 12, label: "   " },
    { kind: "check", value: 12, label: "x".repeat(41) },
    { kind: "check", value: 12, label: "Sneak\ning" },
    { kind: "check", value: 12, label: "Sneak\uD800" },
    { kind: "check", value: 12, label: 7 },
  ]) {
    await expect(actions.get("roll")!.executes(inChannel, payload)).rejects.toThrow(BAD_PAYLOAD);
  }
  expect(sent).toHaveLength(0);
});

test("a display name and a label with markup are escaped in the check message", async () => {
  const { actions, sent } = freshSetup("<img src=x onerror=alert(1)>", facesDie(5));

  await actions.get("roll")!.executes(inChannel, { kind: "check", value: 12, label: "<b>Sneak</b>" });

  expect(sent[0]!.content).toBe(
    "<p><strong>&lt;img src=x onerror=alert(1)&gt;</strong> rolled &lt;b&gt;Sneak&lt;/b&gt; against 12: 5. <strong>Success.</strong></p>",
  );
});

const NO_WRITE = "ROLL_NO_WRITE: You cannot write in this channel. Open a channel you can write in and roll again.";
const dicePayload = { kind: "dice", notation: "2d6+1" };
const checkPayload = { kind: "check", value: 12, label: "Sneaking" };

test("the roll action asks the host whether the caller may send messages, on the server and in the open channel", async () => {
  const { actions, rightsAsked } = freshSetup();

  await actions.get("roll")!.executes(inChannel, checkPayload);

  expect(rightsAsked).toEqual([
    ["userCan", 7, Permission.SEND_MESSAGES],
    ["userCanInChannel", 7, 5, ChannelPermission.SEND_MESSAGES],
  ]);
});

test.each([
  ["on the server", "global", "dice", dicePayload],
  ["on the server", "global", "check", checkPayload],
  ["in the channel", "inChannel", "dice", dicePayload],
  ["in the channel", "inChannel", "check", checkPayload],
] as const)("the roll action refuses a caller who may not write %s (%s, %s) and posts nothing", async (_where, right, _kind, payload) => {
  const { actions, sent, rights } = freshSetup();
  rights[right] = false;

  await expect(actions.get("roll")!.executes(inChannel, payload)).rejects.toThrow(NO_WRITE);
  expect(sent).toHaveLength(0);
});

test("the roll action reads the payload, then the channel, then the right to write", async () => {
  const { actions, sent, rights, rightsAsked } = freshSetup();
  rights.global = false;
  rights.inChannel = false;
  const noChannel: TInvokerContext = { userId: 7, source: "api", locale: "en" };

  await expect(actions.get("roll")!.executes(noChannel, { kind: "check" })).rejects.toThrow(BAD_PAYLOAD);
  await expect(actions.get("roll")!.executes(noChannel, checkPayload)).rejects.toThrow("ROLL_NO_CHANNEL: ");
  expect([rightsAsked, sent]).toEqual([[], []]);
});

test("the roll and check commands ask no rights: the host checks them before a command runs", async () => {
  const { commands, sent, rights, rightsAsked } = freshSetup();
  rights.global = false;
  rights.inChannel = false;

  await commands.get("db-roll")!.executes(inChannel, { term: "d20" });
  await commands.get("db-check")!.executes(inChannel, { value: "12" });

  expect([sent.length, rightsAsked]).toEqual([2, []]);
});
