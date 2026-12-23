import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { CHARACTER_SCHEMA_VERSION, CHECK_ROLL_COMPONENT, ROLL_NO_PUSH, type Character, type CharacterPatch, type CharacterView, type DeathRolls } from "../contract";
import { registerCharacters } from "./characters";
import { cardOf, fakeContext } from "./fake-context";
import { PLUGIN_PERMISSIONS } from "./rights";
import { registerRoll } from "./roll";
import { createWriteQueue } from "./write-queue";

const PLAYER = 7;
const GM = 9;
const GM_ROLE = 5;
const DM = 8;
const VOICE = 20;
const player: TInvokerContext = { userId: PLAYER, source: "api", locale: "en", channelId: 3 };
const gm: TInvokerContext = { ...player, userId: GM };
const SNEAKING = { name: "Sneaking", attribute: "AGL" as const, value: 5, trained: false, advancement: false };

/** The real character and roll actions on slow storage; the dice show `faces` in order. */
async function setup(...faces: number[]) {
  const users = [
    { id: PLAYER, roleIds: [2], name: "Alice" },
    { id: GM, roleIds: [GM_ROLE], name: "Gwen" },
  ];
  const fake = fakeContext({ users, gmRole: GM_ROLE, slowStorage: true, dms: [DM], voice: new Map([[VOICE, [PLAYER, GM]]]) });
  const dice = { left: faces };
  fake.ctx.permissions.register(PLUGIN_PERMISSIONS);
  registerRoll(fake.ctx, await registerCharacters(fake.ctx, createWriteQueue()), () => dice.left.shift()!);
  const call = (name: string, payload: unknown, invoker = player) => fake.actions.get(name)!(invoker, payload);
  const deathRoll = (more: object = {}, invoker = player) => call("roll", { kind: "deathRoll", ...more }, invoker);
  const create = async (deathRolls: Partial<DeathRolls> = {}, patch: CharacterPatch = {}) =>
    (await call("char.create", {
      name: "Ylva",
      hp: { current: 0, max: 14 },
      attributes: { STR: 4, CON: 14, AGL: 5, INT: 6, WIL: 7, CHA: 8 },
      skills: [SNEAKING],
      deathRolls,
      ...patch,
    })) as CharacterView;
  const storedOf = ({ id }: CharacterView) => JSON.parse(fake.stored.get(`char:${id}`)!) as Character;
  /** everything a refused roll must leave as it was */
  const traces = () => ({ stored: Object.fromEntries(fake.stored), pushes: fake.pushes.length, messages: fake.messages.size, dice: dice.left.length });
  const posted = () => [...fake.messages.values()].at(-1);
  /** runs after the card is in the channel and before the roll is counted */
  const afterCard = (work: () => unknown) => {
    const { send } = fake.ctx.messages;
    fake.ctx.messages.send = async (...args) => {
      const answer = await send(...args);
      await work();
      return answer;
    };
  };
  return { ...fake, call, deathRoll, create, storedOf, traces, posted, afterCard };
}
const refusal = (work: Promise<unknown>) => work.then(() => "resolved", (error: Error) => error.message);

test("a death roll with a boon rolls two d20 against CON, posts the check card with a sentence of its own and answers what the card shows", async () => {
  const { create, deathRoll, posted } = await setup(15, 3);
  await create();
  const answer = await deathRoll({ mode: "boon" });
  expect(answer).toEqual({ value: 14, mode: "boon", rolls: [15, 3], keptIndex: 1, outcome: "success", rollId: expect.any(String) });
  expect(posted()).toMatchObject({ channelId: 3, components: [{ name: CHECK_ROLL_COMPONENT, props: cardOf(answer) }] });
  expect(posted()!.content).toBe("<p><strong>Alice</strong> rolled a death roll against CON 14 with a boon: 15 and 3, kept 3. <strong>Success.</strong></p>");
});

test.each([
  ["en", 9, "<p><strong>Alice</strong> rolled a death roll against CON 14: 9. <strong>Success.</strong></p>"],
  ["en", 15, "<p><strong>Alice</strong> rolled a death roll against CON 14: 15. <strong>Failure.</strong></p>"],
  ["en", 1, "<p><strong>Alice</strong> rolled a death roll against CON 14: 1. <strong>Dragon, two successes.</strong></p>"],
  ["en", 20, "<p><strong>Alice</strong> rolled a death roll against CON 14: 20. <strong>Demon, two failures.</strong></p>"],
  ["de", 9, "<p><strong>Alice</strong> würfelt einen Todeswurf gegen KON 14: 9. <strong>Erfolg.</strong></p>"],
  ["de", 15, "<p><strong>Alice</strong> würfelt einen Todeswurf gegen KON 14: 15. <strong>Fehlschlag.</strong></p>"],
  ["de", 1, "<p><strong>Alice</strong> würfelt einen Todeswurf gegen KON 14: 1. <strong>Drache, zwei Erfolge.</strong></p>"],
  ["de", 20, "<p><strong>Alice</strong> würfelt einen Todeswurf gegen KON 14: 20. <strong>Dämon, zwei Fehlschläge.</strong></p>"],
])("on a server set to %s a death roll of %i reads as its outcome", async (language, face, sentence) => {
  const { create, deathRoll, settings, posted } = await setup(face);
  settings.language = language;
  await create();
  await deathRoll();
  expect(posted()!.content).toBe(sentence);
});

test("on a server set to German a death roll with a bane reads German", async () => {
  const { create, deathRoll, settings, posted } = await setup(3, 15);
  settings.language = "de";
  await create();
  await deathRoll({ mode: "bane" });
  expect(posted()!.content).toBe("<p><strong>Alice</strong> würfelt einen Todeswurf gegen KON 14 mit Nachteil: 3 und 15, behalten 15. <strong>Fehlschlag.</strong></p>");
});

test.each([
  ["a success", 9, { successes: 1, failures: 1 }],
  ["a dragon", 1, { successes: 2, failures: 1 }],
  ["a failure", 15, { successes: 0, failures: 2 }],
  ["a demon", 20, { successes: 0, failures: 3 }],
])("%s is counted in the stored character, which changes in nothing else, and pushed to owner, game masters and voice channel", async (_what, face, counted) => {
  const { create, deathRoll, storedOf, pushes } = await setup(face);
  const character = await create({ failures: 1 });
  const before = storedOf(character);
  const pushed = pushes.length;
  await deathRoll();
  expect(storedOf(character)).toEqual({ ...before, deathRolls: counted });
  const [toUsers, ...others] = pushes.slice(pushed);
  expect(toUsers).toMatchObject({ to: "users", userIds: [PLAYER, GM], data: { type: "character", character: { deathRolls: counted } } });
  expect(others.map((push) => push.data.type)).toEqual(["voiceState"]);
});

test("a character healed between the roll and the count keeps both counts at 0, and the roll stands", async () => {
  const { create, deathRoll, call, storedOf, messages, afterCard } = await setup(9);
  const character = await create({ successes: 1 });
  afterCard(() => call("char.update", { characterId: character.id, patch: { hp: { current: 2 } } }, gm));
  expect(await deathRoll()).toMatchObject({ outcome: "success" });
  expect([storedOf(character).hp.current, storedOf(character).deathRolls, messages.size]).toEqual([2, { successes: 0, failures: 0 }, 1]);
});

test("healed, the character's record is not written again by the roll", async () => {
  const { create, deathRoll, call, pushes, afterCard } = await setup(9);
  const character = await create();
  let pushed = 0;
  afterCard(async () => {
    await call("char.update", { characterId: character.id, patch: { hp: { current: 2 } } }, gm);
    pushed = pushes.length;
  });
  await deathRoll();
  expect([pushed > 0, pushes.length - pushed]).toEqual([true, 0]);
});

test("two death rolls at the same time over two successes post two cards and count one", async () => {
  const { create, deathRoll, storedOf, messages } = await setup(9, 15);
  const character = await create({ successes: 2, failures: 1 });
  expect(await Promise.all([refusal(deathRoll()), refusal(deathRoll())])).toEqual(["resolved", "resolved"]);
  expect([messages.size, storedOf(character).deathRolls]).toEqual([2, { successes: 3, failures: 1 }]);
});

test("the count goes to the character who rolled, even after another one became active", async () => {
  const { create, deathRoll, call, storedOf, afterCard } = await setup(9);
  const [ylva, orm] = [await create(), await create({}, { name: "Orm" })];
  afterCard(() => call("char.setActive", { characterId: orm.id }));
  await deathRoll();
  expect([storedOf(ylva).deathRolls.successes, storedOf(orm).deathRolls.successes]).toEqual([1, 0]);
});

test("a circle set between the card and the count and the roll itself both stand", async () => {
  const { create, deathRoll, call, storedOf, afterCard } = await setup(9);
  const character = await create({ successes: 1 });
  afterCard(() => call("char.update", { characterId: character.id, patch: { deathRolls: { failures: 2 } } }));
  await deathRoll();
  expect(storedOf(character).deathRolls).toEqual({ successes: 2, failures: 2 });
});

test("a count that cannot be saved is logged, and the roll still answers with the card it posted", async () => {
  const { create, deathRoll, stored, errors, messages, afterCard } = await setup(9);
  const character = await create();
  afterCard(() => stored.set(`char:${character.id}`, JSON.stringify({ ...character, schemaVersion: CHARACTER_SCHEMA_VERSION + 1 })));
  expect(await deathRoll()).toMatchObject({ value: 14, outcome: "success" });
  expect([messages.size, errors.filter((error) => error.includes(`Could not count a death roll of ${character.id}`)).length]).toEqual([1, 1]);
});

test("a death roll whose card cannot be sent is not counted", async () => {
  const { create, deathRoll, storedOf, ctx } = await setup(9);
  const character = await create();
  ctx.messages.send = async () => {
    throw new Error("channel gone");
  };
  expect(await refusal(deathRoll())).toBe("channel gone");
  expect(storedOf(character).deathRolls).toEqual({ successes: 0, failures: 0 });
});

const NOT_DYING = "ROLL_NOT_DYING: Death rolls are only for a character at 0 HP.";
const DONE = "ROLL_DEATH_ROLLS_DONE: The death rolls are decided. Raise HP above 0 or lower a counter to roll again.";

test.each([
  ["above 0 HP", {}, { hp: { current: 1, max: 14 } }, NOT_DYING, "ROLL_NOT_DYING: Todeswürfe gibt es nur für einen Charakter mit 0 TP."],
  ["with three successes", { successes: 3 }, {}, DONE, "ROLL_DEATH_ROLLS_DONE: Die Todeswürfe sind entschieden. Setze die TP über 0 oder einen Zähler herunter, um wieder zu würfeln."],
  ["with three failures", { failures: 3 }, {}, DONE, "ROLL_DEATH_ROLLS_DONE: Die Todeswürfe sind entschieden. Setze die TP über 0 oder einen Zähler herunter, um wieder zu würfeln."],
])("%s a death roll is refused in the caller's language and rolls, saves, pushes and posts nothing", async (_what, counts, patch, english, german) => {
  const { create, deathRoll, traces, userData } = await setup(9);
  await create(counts, patch);
  const before = traces();
  expect(await refusal(deathRoll())).toBe(english);
  userData.set(PLAYER, { language: "de" });
  expect(await refusal(deathRoll())).toBe(german);
  expect(traces()).toEqual(before);
});

test("a stored character above 0 HP with a full count is refused for its HP, not for the count", async () => {
  const { create, deathRoll, stored } = await setup();
  const { active: _, ...record } = await create({ successes: 3 });
  stored.set(`char:${record.id}`, JSON.stringify({ ...record, hp: { current: 5, max: 14 } }));
  expect(await refusal(deathRoll())).toBe(NOT_DYING);
});

test("a death roll reads the payload, then the channel, then the right to write, then the character; each refusal rolls, saves, pushes and posts nothing", async () => {
  const { create, deathRoll, ctx, traces, call } = await setup(9);
  const { id } = await create({}, { hp: { current: 5, max: 14 } });
  await call("char.setActive", { characterId: null });
  const before = traces();
  const closed = { ...player, channelId: undefined };
  const code = async (more: object, invoker = player) => (await refusal(deathRoll(more, invoker))).split(":")[0];
  const { userCan } = ctx.permissions;
  ctx.permissions.userCan = async () => false;
  const codes = [await code({ mode: "Boon" }, closed), await code({}, closed), await code({}, { ...player, channelId: DM }), await code({})];
  ctx.permissions.userCan = userCan;
  codes.push(await code({}));
  expect(codes).toEqual(["ROLL_BAD_PAYLOAD", "ROLL_NO_CHANNEL", "ROLL_IN_DM", "ROLL_NO_WRITE", "ROLL_NO_CHARACTER"]);
  expect(traces()).toEqual(before);
  await call("char.setActive", { characterId: id });
  expect(await code({})).toBe("ROLL_NOT_DYING");
});

test.each([null, "", "Boon"])("a death roll with the mode %p is refused as a bad payload that names the death roll", async (mode) => {
  const { create, deathRoll, traces } = await setup(9);
  await create();
  const before = traces();
  const said = await refusal(deathRoll({ mode }));
  expect(said).toStartWith("ROLL_BAD_PAYLOAD: ");
  expect(said).toContain("{ kind: 'deathRoll', mode?: 'boon' | 'bane' }");
  expect(traces()).toEqual(before);
});

test("a value, a character, a user or counts in the payload are ignored: the caller's own active character rolls", async () => {
  const { create, deathRoll, storedOf } = await setup(9);
  const [ylva, orm] = [await create(), await create({}, { name: "Orm" })];
  expect(await deathRoll({ value: 20, CON: 20, characterId: orm.id, userId: GM, deathRolls: { successes: 3 } })).toMatchObject({ value: 14 });
  expect([storedOf(ylva).deathRolls, storedOf(orm).deathRolls]).toEqual([{ successes: 1, failures: 0 }, { successes: 0, failures: 0 }]);
  expect((await refusal(deathRoll({}, gm))).split(":")[0]).toBe("ROLL_NO_CHARACTER");
});

const push = { kind: "push", condition: "angry" };
const sneak = { kind: "skill", skillIndex: 0 };

test.each([
  ["a success", 9],
  ["a failure", 15],
])("a death roll that is %s ends the offer to push a failed skill roll and offers none of its own", async (_what, face) => {
  const { create, deathRoll, call, storedOf } = await setup(19, face, 2);
  const character = await create();
  await call("roll", sneak);
  await deathRoll();
  expect(await refusal(call("roll", push))).toBe(ROLL_NO_PUSH);
  expect(storedOf(character).conditions.angry).toBe(false);
});

test("a death roll whose card cannot be sent leaves the failed skill roll to push", async () => {
  const { create, deathRoll, call, ctx } = await setup(19, 9, 2);
  await create();
  await call("roll", sneak);
  const { send } = ctx.messages;
  ctx.messages.send = async () => {
    throw new Error("channel gone");
  };
  expect(await refusal(deathRoll())).toBe("channel gone");
  ctx.messages.send = send;
  expect(await refusal(call("roll", push))).toBe("resolved");
});

test.each([
  ["above 0 HP", { hp: { current: 1 } }],
  ["with a full count", { deathRolls: { failures: 3 } }],
])("a death roll refused %s leaves the failed skill roll to push", async (_what, patch) => {
  const { create, deathRoll, call } = await setup(19, 2);
  const { id } = await create();
  await call("roll", sneak);
  await call("char.update", { characterId: id, patch });
  expect(await refusal(deathRoll())).not.toBe("resolved");
  expect(await refusal(call("roll", push))).toBe("resolved");
});

test.each([1, 20])("a death roll of %i marks no skill for advancement", async (face) => {
  const { create, deathRoll, storedOf } = await setup(face);
  const character = await create();
  await deathRoll();
  expect(storedOf(character).skills).toEqual([SNEAKING]);
});
