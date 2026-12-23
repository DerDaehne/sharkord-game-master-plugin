import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { DICE_ROLL_COMPONENT, ROLL_NO_PUSH, type Character, type CharacterPatch, type CharacterView } from "../contract";
import type { RollDie } from "../dice/dice";
import { registerCharacters } from "./characters";
import { fakeContext } from "./fake-context";
import { registerRoll } from "./roll";
import { ROLL_PERMISSION, PLUGIN_PERMISSIONS } from "./rights";
import { createWriteQueue, type WriteQueue } from "./write-queue";

const PLAYER = 7;
const GM = 9;
const GM_ROLE = 5;
const DM = 8;
const VOICE = 20;
const player: TInvokerContext = { userId: PLAYER, source: "api", locale: "en", channelId: 3 };
const gm: TInvokerContext = { ...player, userId: GM };

/** The real character and roll actions on slow storage; the dice show `faces` in order and are counted. */
async function setup(...faces: number[]) {
  const users = [
    { id: PLAYER, roleIds: [2], name: "Al<i>ce" },
    { id: GM, roleIds: [GM_ROLE], name: "Gwen" },
  ];
  const fake = fakeContext({ users, gmRole: GM_ROLE, slowStorage: true, dms: [DM], voice: new Map([[VOICE, [PLAYER, GM]]]) });
  const dice = { rolled: 0 };
  const die: RollDie = () => ((dice.rolled += 1), faces.shift()!);
  fake.ctx.permissions.register(PLUGIN_PERMISSIONS);
  const queue = createWriteQueue();
  registerRoll(fake.ctx, await registerCharacters(fake.ctx, queue), die);
  const call = (name: string, payload: unknown, invoker = player) => fake.actions.get(name)!(invoker, payload);
  const rest = (payload: object, invoker = player) => call("roll", { kind: "rest", ...payload }, invoker);
  const create = async (patch: CharacterPatch = {}) =>
    (await call("char.create", { name: "Ylva", hp: { current: 3, max: 14 }, wp: { current: 2, max: 11 }, conditions: { scared: true, dazed: true }, ...patch })) as CharacterView;
  const storedOf = ({ id }: CharacterView) => JSON.parse(fake.stored.get(`char:${id}`)!) as Character;
  /** everything a refused rest must leave as it was */
  const traces = () => ({ stored: Object.fromEntries(fake.stored), pushes: fake.pushes.length, messages: fake.messages.size, dice: dice.rolled });
  const posted = () => [...fake.messages.values()].at(-1);
  return { ...fake, dice, queue, call, rest, create, storedOf, traces, posted };
}
/** Keeps the player's writes waiting; `queued` resolves once that many tasks wait behind it. */
function holdQueue(queue: WriteQueue) {
  const gate = Promise.withResolvers<void>();
  const run = queue.run;
  let waiting = 0;
  void run(PLAYER, () => gate.promise);
  queue.run = (key, task) => ((waiting += 1), run(key, task));
  const queued = async (count: number) => {
    while (waiting < count) await Bun.sleep(1);
  };
  return { queued, release: gate.resolve };
}
const refusal = (work: Promise<unknown>) => work.then(() => "resolved", (error: Error) => error.message);

test("a stretch rest saves the rolled HP and WP and the healed condition, tells owner, game masters and voice channel, and posts text and both dice", async () => {
  const { create, rest, storedOf, pushes, posted } = await setup(4, 2);
  const character = await create();
  const before = pushes.length;

  expect(await rest({ rest: "stretch", condition: "scared" })).toEqual({ rest: "stretch", hp: 4, wp: 2, healed: ["scared"], posted: true, rollId: expect.any(String) });

  const { active: _, ...record } = character;
  expect(storedOf(character)).toEqual({ ...record, hp: { current: 7, max: 14 }, wp: { current: 4, max: 11 }, conditions: { ...record.conditions, scared: false } });
  expect(pushes.slice(before).map((push) => [push.to === "users" ? push.userIds : push.channelId, push.data.type])).toEqual([
    [[PLAYER, GM], "character"],
    [VOICE, "voiceState"],
  ]);
  expect(posted()).toMatchObject({
    channelId: 3,
    content: "<p><strong>Al&lt;i&gt;ce</strong> rests. Stretch rest (HP d6 = 4, WP d6 = 2): <strong>+4 HP, +2 WP, no longer scared</strong></p>",
    components: [
      { name: DICE_ROLL_COMPONENT, props: { pool: "hp", notation: "d6", total: 4 } },
      { name: DICE_ROLL_COMPONENT, props: { pool: "wp", notation: "d6", total: 2 } },
    ],
  });
});

test("on a server set to German the channel reads German, with the points gained below the dice", async () => {
  const { create, rest, settings, posted } = await setup(6, 5, 3);
  settings.language = "de";
  await create({ hp: { current: 12, max: 14 } });
  await rest({ rest: "stretch", condition: "dazed", tended: true });
  expect(posted()!.content).toBe("<p><strong>Al&lt;i&gt;ce</strong> rastet. Kurze Rast (TP 2d6 = 11, WP d6 = 3): <strong>+2 TP, +3 WP, nicht mehr benommen</strong></p>");
});

test("a round rest changes only WP; a shift rest fills everything without a die or a card", async () => {
  const { create, rest, storedOf, posted, dice } = await setup(5);
  const character = await create();
  await rest({ rest: "round" });
  const { hp, wp, conditions } = storedOf(character);
  expect([hp.current, wp.current, conditions.scared, conditions.dazed]).toEqual([3, 7, true, true]);

  await rest({ rest: "shift" });
  const rested = storedOf(character);
  expect([rested.hp.current, rested.wp.current, Object.values(rested.conditions).some(Boolean), dice.rolled]).toEqual([14, 11, false, 1]);
  expect([posted()!.content, posted()!.components]).toEqual([
    "<p><strong>Al&lt;i&gt;ce</strong> rests. Shift rest: <strong>+11 HP, +4 WP, no longer dazed, scared</strong></p>",
    [],
  ]);
});

test("numbers, dice, a character and a user in the payload are ignored", async () => {
  const { create, rest, storedOf } = await setup(1, 1);
  const character = await create();
  const other = await create({ hp: { current: 1, max: 14 } });
  await rest({ rest: "stretch", hp: 14, wp: 11, gained: 9, notation: "9d6", total: 50, characterId: other.id, userId: GM });
  const { hp, wp } = storedOf(character);
  expect([hp.current, wp.current, storedOf(other).hp.current]).toEqual([4, 3, 1]);
});

const BAD_PAYLOAD = "ROLL_BAD_PAYLOAD: ";
test.each([
  ["an unknown rest", { rest: "nap" }],
  ["a rest that every object has a key for", { rest: "toString" }],
  ["no rest", {}],
  ["an unknown condition", { rest: "stretch", condition: "tired" }],
  ["a condition that every object has a key for", { rest: "stretch", condition: "__proto__" }],
  ["several conditions", { rest: "stretch", condition: ["scared"] }],
  ["a number for being tended to", { rest: "stretch", tended: 1 }],
])("%s is refused and rolls, saves, pushes and posts nothing", async (_what, payload) => {
  const { create, rest, traces } = await setup();
  await create();
  const before = traces();
  expect(await refusal(rest(payload))).toStartWith(BAD_PAYLOAD);
  expect(traces()).toEqual(before);
});

test.each(["round", "stretch", "shift"])("at 0 HP a %s rest is refused in the caller's language and rolls, saves, pushes and posts nothing", async (kind) => {
  const { create, rest, traces, userData } = await setup();
  await create({ hp: { current: 0, max: 14 }, deathRolls: { successes: 1, failures: 2 } });
  const before = traces();
  expect(await refusal(rest({ rest: kind }))).toBe("ROLL_NO_REST: At 0 HP your character cannot rest. Make death rolls instead.");
  userData.set(PLAYER, { language: "de" });
  expect(await refusal(rest({ rest: kind }))).toBe("ROLL_NO_REST: Bei 0 TP kann dein Charakter nicht rasten. Mach stattdessen Todeswürfe.");
  expect(traces()).toEqual(before);
});

test("without an active character, an open channel or the right to write a rest is refused and rolls, saves, pushes and posts nothing; the host asks for the roll permission", async () => {
  const { create, rest, traces, ctx, policies } = await setup();
  await create();
  const before = traces();
  expect(await refusal(rest({ rest: "shift" }, gm))).toStartWith("ROLL_NO_CHARACTER: ");
  expect(await refusal(rest({ rest: "shift" }, { ...player, channelId: undefined }))).toStartWith("ROLL_NO_CHANNEL: ");
  expect(await refusal(rest({ rest: "shift" }, { ...player, channelId: DM }))).toStartWith("ROLL_IN_DM: ");
  for (const right of ["userCan", "userCanInChannel"] as const) {
    const allowed = { ...ctx.permissions };
    Object.assign(ctx.permissions, { [right]: async () => false });
    expect(await refusal(rest({ rest: "shift" }))).toStartWith("ROLL_NO_WRITE: ");
    Object.assign(ctx.permissions, allowed);
  }
  expect(traces()).toEqual(before);
  expect(policies.get("action:roll")?.requiresPermission).toBe(ROLL_PERMISSION);
});

test("with 1 HP a character still rests", async () => {
  const { create, rest, storedOf } = await setup(4, 2);
  const character = await create({ hp: { current: 1, max: 14 } });
  await rest({ rest: "stretch" });
  expect(storedOf(character).hp.current).toBe(5);
});

test("a change by the game master at the same moment is kept, whichever comes first", async () => {
  const { create, rest, call, storedOf, queue } = await setup(4, 2, 4, 2);
  const character = await create();
  const byGm = (patch: CharacterPatch) => call("char.update", { characterId: character.id, patch }, gm);

  // Both have read what they need and wait for the same queue, the game master's change first.
  const hold = holdQueue(queue);
  const changed = byGm({ hp: { current: 8 }, conditions: { angry: true }, notes: "Cursed" });
  await hold.queued(1);
  const rested = rest({ rest: "stretch", condition: "scared" });
  await hold.queued(2);
  hold.release();
  await Promise.all([changed, rested]);
  const first = storedOf(character);
  expect([first.hp.current, first.wp.current, first.notes, first.conditions]).toMatchObject([12, 4, "Cursed", { angry: true, scared: false, dazed: true }]);

  await Promise.all([rest({ rest: "stretch", condition: "angry" }), byGm({ conditions: { sickly: true }, coins: { gold: 3 } })]);
  const second = storedOf(character);
  expect([second.hp.current, second.wp.current, second.coins.gold, second.conditions]).toMatchObject([14, 6, 3, { angry: false, sickly: true, dazed: true }]);
});

test("a character taken to 0 HP while the rest waits is refused and no die falls", async () => {
  const { create, rest, call, storedOf, dice, messages, queue } = await setup();
  const character = await create();
  const hold = holdQueue(queue);
  const down = call("char.update", { characterId: character.id, patch: { hp: { current: 0 } } }, gm);
  await hold.queued(1);
  const rested = refusal(rest({ rest: "shift" }));
  await hold.queued(2);
  hold.release();
  await down;
  expect([(await rested).split(":")[0], storedOf(character).hp.current, storedOf(character).wp.current, dice.rolled, messages.size]).toEqual(["ROLL_NO_REST", 0, 2, 0, 0]);
});

test("a rest whose message cannot be sent stays saved, says so to the caller and to the log", async () => {
  const { create, rest, storedOf, ctx, errors } = await setup(4, 2);
  const character = await create();
  ctx.messages.send = async () => {
    throw new Error("channel gone");
  };
  expect(await rest({ rest: "stretch" })).toEqual({ rest: "stretch", hp: 4, wp: 2, healed: [], posted: false, rollId: expect.any(String) });
  expect([storedOf(character).hp.current, errors.filter((error) => error.includes("channel gone")).length]).toEqual([7, 1]);
});

test("a rest whose message cannot be sent ends the offer to push too", async () => {
  const { create, rest, call, ctx } = await setup(19, 4, 19);
  await create({ skills: [{ name: "Sneaking", attribute: "AGL", value: 5, trained: false, advancement: false }] });
  await call("roll", { kind: "skill", skillIndex: 0 });
  const { send } = ctx.messages;
  ctx.messages.send = async () => {
    throw new Error("channel gone");
  };
  await rest({ rest: "round" });
  ctx.messages.send = send;
  expect(await refusal(call("roll", { kind: "push", condition: "angry" }))).toBe(ROLL_NO_PUSH);
});

test("a rest ends the offer to push a failed roll, a refused one leaves it", async () => {
  const { create, rest, call } = await setup(19, 19, 19, 4);
  await create({ conditions: {}, skills: [{ name: "Sneaking", attribute: "AGL", value: 5, trained: false, advancement: false }] });
  const fail = () => call("roll", { kind: "skill", skillIndex: 0 });
  await fail();
  await refusal(rest({ rest: "nap" }));
  expect(await refusal(call("roll", { kind: "push", condition: "angry" }))).toBe("resolved");
  await fail();
  await rest({ rest: "round" });
  expect(await refusal(call("roll", { kind: "push", condition: "sickly" }))).toBe(ROLL_NO_PUSH);
});
