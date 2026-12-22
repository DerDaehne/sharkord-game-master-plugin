import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import type { Character, CharacterView } from "../contract";
import { registerCharacters } from "./characters";
import { registerCombat } from "./combat";
import { fakeContext } from "./fake-context";
import { HELP_SHORT, registerHelp } from "./help";
import { PLUGIN_PERMISSIONS } from "./rights";
import { registerRoll } from "./roll";
import { createWriteQueue } from "./write-queue";

const ROLLER = 7;
const GM = 9;
const GM_ROLE = 5;
const CHANNEL = 5;
const HIDDEN_CHANNEL = 6;
const DM = 8;
const VOICE = 10;
/** Above the skill value below, so every check fails and can be pushed. */
const FACE = 15;

const ROLL_IN_DM = "ROLL_IN_DM: Dice cannot be rolled into a direct message. Open a text channel and roll again.";
const COMBAT_IN_DM = "COMBAT_IN_DM: A combat cannot run in a direct message. Open a text channel and try again.";
const HOST_REFUSAL = "Plugins can only send to their own direct messages.";

const invoker = (userId: number, channelId: number): TInvokerContext => ({ userId, source: "chat", locale: "en", channelId, currentVoiceChannelId: VOICE });

/** The roll, combat and help parts over a host with one channel, one hidden channel and one direct message. */
async function setup() {
  const users = [
    { id: ROLLER, roleIds: [2], name: "Alice" },
    { id: GM, roleIds: [GM_ROLE], name: "Gwen" },
  ];
  const fake = fakeContext({ users, gmRole: GM_ROLE, voice: new Map([[VOICE, [GM, ROLLER]]]), dms: [DM], hiddenChannels: [HIDDEN_CHANNEL] });
  const dice = { rolled: 0 };
  const countingDie = () => {
    dice.rolled += 1;
    return FACE;
  };
  const queue = createWriteQueue();
  fake.ctx.permissions.register(PLUGIN_PERMISSIONS);
  const characters = await registerCharacters(fake.ctx, queue);
  registerRoll(fake.ctx, characters, countingDie);
  registerCombat(fake.ctx, queue, characters, () => 0);
  registerHelp(fake.ctx, characters.languages);
  const command = (name: string, channelId: number, args: unknown, userId = ROLLER) => fake.commands.get(name)!.executes(invoker(userId, channelId), args);
  const action = (name: string, channelId: number, payload: unknown) => fake.actions.get(name)!(invoker(ROLLER, channelId), payload);
  /** everything a refused call must leave alone */
  const traces = () => JSON.stringify({ stored: [...fake.stored], messages: [...fake.messages], pushes: fake.pushes, rolled: dice.rolled });
  return { fake, dice, command, action, traces };
}

const refusal = (call: Promise<unknown>) =>
  call.then(
    () => "no error",
    (error: Error) => error.message,
  );

test("the fake host hides a direct message from the plugin and refuses its messages there, like the host", async () => {
  const { fake } = await setup();
  const { channels, messages } = fake.ctx;

  expect([(await channels.get(CHANNEL))?.id, (await channels.get(DM))?.id]).toEqual([CHANNEL, undefined]);
  expect(await refusal(messages.send(DM, "<p>Hello</p>"))).toBe(HOST_REFUSAL);
  expect(fake.messages.size).toBe(0);
});

test("the fake host hides a channel a user cannot see only when asked as that user", async () => {
  const { fake } = await setup();
  const { channels } = fake.ctx;

  expect([(await channels.get(HIDDEN_CHANNEL))?.id, (await channels.get(HIDDEN_CHANNEL, { userId: ROLLER }))?.id]).toEqual([HIDDEN_CHANNEL, undefined]);
});

test.each([
  ["roll", { term: "2d6" }, 2],
  ["check", { value: "12" }, 1],
])("/%s in a direct message is refused with ROLL_IN_DM before a die falls, and rolls in a channel", async (name, args, dicePerRoll) => {
  const { fake, dice, command, traces } = await setup();
  const before = traces();

  expect(await refusal(command(name, DM, args))).toBe(ROLL_IN_DM);
  expect(traces()).toBe(before);

  await command(name, CHANNEL, args);
  expect([dice.rolled, [...fake.messages.values()].map(({ channelId }) => channelId)]).toEqual([dicePerRoll, [CHANNEL]]);
});

test.each([
  ["dice", { kind: "dice", notation: "2d6" }],
  ["a skill", { kind: "skill", skillIndex: 0 }],
  ["a weapon's damage", { kind: "damage", weaponIndex: 0, weaponName: "Dagger" }],
])("the roll action with %s into a direct message is refused with ROLL_IN_DM before a die falls, and rolls in a channel", async (_what, payload) => {
  const { fake, action, traces } = await setup();
  const weapons = [{ name: "Dagger", grip: "1h", range: "2", damage: "d8", durability: 9, features: "" }];
  await action("char.create", CHANNEL, { name: "Ylva", weapons, skills: [{ name: "Sneaking", attribute: "AGL", value: 12, trained: false, advancement: false }] });
  const before = traces();

  expect(await refusal(action("roll", DM, payload))).toBe(ROLL_IN_DM);
  expect(traces()).toBe(before);

  await action("roll", CHANNEL, payload);
  expect(fake.messages.size).toBe(1);
});

test("a push into a direct message is refused with ROLL_IN_DM, takes no condition and leaves the failed roll to push in a channel", async () => {
  const { fake, action, traces } = await setup();
  const skills = [{ name: "Sneaking", attribute: "AGL", value: 12, trained: false, advancement: false }];
  const character = (await action("char.create", CHANNEL, { name: "Ylva", skills })) as CharacterView;
  const dazed = () => (JSON.parse(fake.stored.get(`char:${character.id}`)!) as Character).conditions.dazed;
  await action("roll", CHANNEL, { kind: "skill", skillIndex: 0 });
  const before = traces();
  expect([fake.messages.size, dazed()]).toEqual([1, false]);

  expect(await refusal(action("roll", DM, { kind: "push", condition: "dazed" }))).toBe(ROLL_IN_DM);
  expect(traces()).toBe(before);

  await action("roll", CHANNEL, { kind: "push", condition: "dazed" });
  expect([fake.messages.size, dazed()]).toEqual([2, true]);
});

test("a roll into a channel the caller cannot see is refused as not writable, not as a direct message", async () => {
  const { action, traces } = await setup();
  const before = traces();

  expect(await refusal(action("roll", HIDDEN_CHANNEL, { kind: "dice", notation: "2d6" }))).toStartWith("ROLL_NO_WRITE: ");
  expect(traces()).toBe(before);
});

test.each([[{ sub: "start" }], [{ sub: "add", who: "Orc" }], [{ sub: "next" }], [{ sub: "swap", who: "1", with: "2" }], [{ sub: "end" }]])(
  "/combat %j in a direct message is refused with COMBAT_IN_DM and stores, sends and pushes nothing",
  async (args) => {
    const { command, traces } = await setup();
    const before = traces();

    expect(await refusal(command("combat", DM, args, GM))).toBe(COMBAT_IN_DM);
    expect(traces()).toBe(before);
  },
);

test("the game master starts a combat in a channel with what a direct message refuses", async () => {
  const { fake, command } = await setup();

  await command("combat", CHANNEL, { sub: "start" }, GM);

  expect([fake.stored.has(`combat:${CHANNEL}`), fake.messages.size]).toEqual([true, 1]);
});

test("a combat in a channel hidden from users is not taken for one in a direct message", async () => {
  const { fake, command } = await setup();

  await command("combat", HIDDEN_CHANNEL, { sub: "start" }, GM);

  expect([fake.stored.has(`combat:${HIDDEN_CHANNEL}`), fake.messages.size]).toEqual([true, 1]);
});

test("in a direct message a player still learns only COMBAT_NOT_GM and a wrong subcommand only COMBAT_BAD_SUBCOMMAND", async () => {
  const { command } = await setup();

  expect(await refusal(command("combat", DM, { sub: "start" }, ROLLER))).toStartWith("COMBAT_NOT_GM: ");
  expect(await refusal(command("combat", DM, { sub: "dance" }, GM))).toStartWith("COMBAT_BAD_SUBCOMMAND: ");
});

test.each([
  ["roll", { term: "2d6", secret: true }],
  ["check", { value: "12", secret: true }],
])("/%s with secret in a direct message answers as in a channel and pushes to the game master without a message", async (name, args) => {
  const { fake, command } = await setup();
  const inChannel = await command(name, CHANNEL, args);
  expect(fake.pushes.length).toBe(1);

  const inDm = await command(name, DM, args);

  expect([typeof inDm, inDm]).toEqual(["string", inChannel]);
  expect(fake.pushes.map((push) => (push.to === "users" ? push.userIds : []))).toEqual([[GM], [GM]]);
  expect(JSON.stringify(fake.pushes[1])).toBe(JSON.stringify(fake.pushes[0]));
  expect(fake.messages.size).toBe(0);
});

test("/help-gamemaster answers in a direct message as in a channel", async () => {
  const { fake, command } = await setup();

  expect([await command("help-gamemaster", DM, {}), await command("help-gamemaster", CHANNEL, {})]).toEqual([HELP_SHORT.en, HELP_SHORT.en]);
  expect(fake.messages.size).toBe(0);
});
