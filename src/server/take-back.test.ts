import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { CHECK_ROLL_COMPONENT, DICE_ROLL_COMPONENT, isNotLast, ROLL_NO_PUSH, ROLL_NOT_LAST, type Character, type CharacterPatch, type CharacterView, type RestResult, type TakenBack } from "../contract";
import type { CheckResult } from "../dice/check";
import { registerCharacters } from "./characters";
import { fakeContext } from "./fake-context";
import { PLUGIN_PERMISSIONS, ROLL_PERMISSION } from "./rights";
import { registerRoll } from "./roll";
import { createWriteQueue } from "./write-queue";

const PLAYER = 7;
const OTHER = 8;
const GM = 9;
const GM_ROLE = 5;
const player: TInvokerContext = { userId: PLAYER, source: "api", locale: "en", channelId: 3 };
const other: TInvokerContext = { ...player, userId: OTHER };
const gm: TInvokerContext = { ...player, userId: GM };

const DRAGON = 1;
const FAIL = 19;
const SKILL = { kind: "skill", skillIndex: 0 };
const PUSH = { kind: "push", condition: "angry" };
const DEATH_ROLL = { kind: "deathRoll" };
const DAMAGE = { kind: "damage", weaponIndex: 0, weaponName: "Broadsword" };
const STRETCH = { kind: "rest", rest: "stretch", condition: "scared" };
const SHIFT = { kind: "rest", rest: "shift" };
const DYING: CharacterPatch = { hp: { current: 0 }, deathRolls: { successes: 1, failures: 1 } };

/** The real character and roll actions on slow storage; the dice show `faces` in order. */
async function setup(...faces: number[]) {
  const users = [
    { id: PLAYER, roleIds: [2], name: "Al<i>ce" },
    { id: OTHER, roleIds: [2], name: "Bo" },
    { id: GM, roleIds: [GM_ROLE], name: "Gwen" },
  ];
  const fake = fakeContext({ users, gmRole: GM_ROLE, slowStorage: true });
  fake.ctx.permissions.register(PLUGIN_PERMISSIONS);
  const queue = createWriteQueue();
  registerRoll(fake.ctx, await registerCharacters(fake.ctx, queue), () => faces.shift()!);
  const call = (name: string, payload: unknown, invoker = player) => fake.actions.get(name)!(invoker, payload);
  const roll = async (payload: object, invoker = player) => (await call("roll", payload, invoker)) as (CheckResult | RestResult) & { rollId: string };
  const takeBack = (rollId: unknown, invoker = player) => call("roll", { kind: "takeBack", rollId }, invoker) as Promise<TakenBack>;
  const create = async (patch: CharacterPatch = {}, invoker = player) =>
    (await call(
      "char.create",
      {
        name: "Ylva",
        hp: { current: 3, max: 14 },
        wp: { current: 2, max: 11 },
        conditions: { scared: true, dazed: true },
        skills: [{ name: "Sneaking", attribute: "STR", value: 5, trained: false, advancement: false }],
        weapons: [{ name: "Broadsword", grip: "1h", range: "2", damage: "2d8", durability: 15, features: "" }],
        ...patch,
      },
      invoker,
    )) as CharacterView;
  const storedOf = ({ id }: CharacterView) => JSON.parse(fake.stored.get(`char:${id}`)!) as Character;
  const byGm = ({ id }: CharacterView, patch: CharacterPatch) => call("char.update", { characterId: id, patch }, gm);
  const traces = () => ({ stored: Object.fromEntries(fake.stored), pushes: fake.pushes.length, messages: structuredClone([...fake.messages.values()]) });
  const posted = () => [...fake.messages.values()].at(-1)!;
  return { ...fake, queue, call, roll, takeBack, create, storedOf, byGm, traces, posted };
}
const refusal = (work: Promise<unknown>) => work.then(() => "resolved", (error: Error) => error.message);
const DONE = { kept: [], marked: true };

test.each<[string, number[], object[], CharacterPatch, boolean]>([
  ["a Dragon on a skill or an attack, with its mark", [DRAGON], [SKILL], {}, true],
  ["a push with its condition", [FAIL, 3], [SKILL, PUSH], {}, true],
  ["a pushed Dragon with condition and mark", [FAIL, DRAGON], [SKILL, PUSH], {}, true],
  ["damage", [4, 4], [DAMAGE], {}, false],
  ["a death roll", [3, 3], [DEATH_ROLL], DYING, true],
  ["a Dragon on a death roll, whose second success was already full", [DRAGON, DRAGON], [DEATH_ROLL], { ...DYING, deathRolls: { successes: 2, failures: 0 } }, true],
  ["a stretch rest with HP, WP and the healed condition", [4, 2], [STRETCH], {}, true],
  ["a shift rest", [], [SHIFT], {}, true],
])("taking back %s leaves the character as it was before", async (_what, faces, rolls, patch, changes) => {
  const { create, roll, takeBack, storedOf, posted } = await setup(...faces);
  const character = await create(patch);
  const before = storedOf(character);
  let rollId = "";
  for (const payload of rolls) rollId = (await roll(payload)).rollId;
  expect(Bun.deepEquals(storedOf(character), before)).toBe(!changes);

  expect(await takeBack(rollId)).toEqual(DONE);

  expect(storedOf(character)).toEqual(before);
  expect(posted().content).toContain("Taken back");
});

test("the owner, the game masters and the voice card hear of the values put back", async () => {
  const { create, roll, takeBack, pushes, voice } = await setup(4, 2);
  voice.set(20, [PLAYER]);
  const { rollId } = (await create(), await roll(STRETCH));
  const before = pushes.length;
  await takeBack(rollId);
  expect(pushes.slice(before)).toMatchObject([
    { userIds: [PLAYER, GM], data: { type: "character", character: { hp: { current: 3 }, wp: { current: 2 }, conditions: { scared: true } } } },
    { channelId: 20, data: { type: "voiceState", state: { hp: { current: 3 } } } },
  ]);
});

test("values changed since the roll stay and are named, the others go back", async () => {
  const { create, roll, takeBack, byGm, storedOf } = await setup(4, 2);
  const character = await create();
  const { rollId } = await roll(STRETCH);
  await byGm(character, { hp: { current: 6 }, notes: "Hit" });

  expect(await takeBack(rollId)).toEqual({ kept: ["hp"], marked: true });

  const { hp, wp, conditions, notes } = storedOf(character);
  expect([hp.current, wp.current, conditions.scared, notes]).toEqual([6, 2, true, "Hit"]);
});

test("a value someone put back by hand already is not named, and a value changed and set again to what the roll gave goes back", async () => {
  const { create, roll, takeBack, byGm, storedOf } = await setup(4, 2);
  const character = await create();
  const { rollId } = await roll(STRETCH);
  await byGm(character, { hp: { current: 3 }, wp: { current: 9 } });
  await byGm(character, { wp: { current: 4 } });
  expect(await takeBack(rollId)).toEqual(DONE);
  expect([storedOf(character).hp.current, storedOf(character).wp.current]).toEqual([3, 2]);
});

test("a death roll counted on since keeps its count and names it", async () => {
  const { create, roll, takeBack, byGm, storedOf } = await setup(3);
  const character = await create(DYING);
  const { rollId } = await roll(DEATH_ROLL);
  await byGm(character, { deathRolls: { successes: 3 } });
  expect(await takeBack(rollId)).toEqual({ kept: ["successes"], marked: true });
  expect(storedOf(character).deathRolls).toEqual({ successes: 3, failures: 1 });
});

test("a changed value of the marked skill does not keep its mark, another skill in its place does", async () => {
  const { create, roll, takeBack, byGm, storedOf } = await setup(DRAGON, DRAGON);
  const character = await create();
  const [sneaking] = character.skills;
  const first = await roll(SKILL);
  await byGm(character, { skills: [{ ...sneaking!, value: 9, advancement: true }] });
  expect(await takeBack(first.rollId)).toEqual(DONE);
  expect(storedOf(character).skills).toEqual([{ ...sneaking!, value: 9 }]);

  const second = await roll(SKILL);
  const moved = [{ ...sneaking!, name: "Riding", advancement: true }, { ...sneaking!, advancement: true }];
  await byGm(character, { skills: moved });
  expect(await takeBack(second.rollId)).toEqual({ kept: [{ advancement: "Sneaking" }], marked: true });
  expect(storedOf(character).skills).toEqual(moved);
});

test.each([
  ["en", "Taken back:", "rolled Sneaking against 5: 19. <strong>Failure.</strong>"],
  ["de", "Zurückgenommen:", "würfelt Sneaking gegen 5: 19. <strong>Fehlschlag.</strong>"],
])("in %s the message keeps all it said behind the word for it, and its card is marked", async (language, word, said) => {
  const { create, roll, takeBack, settings, posted } = await setup(FAIL);
  settings.language = language;
  await create();
  const { rollId } = await roll(SKILL);
  const before = structuredClone(posted());
  // The words around it stay in the language it was sent in.
  settings.language = language === "de" ? "en" : "de";
  await takeBack(rollId);
  expect(before.content).toBe(`<p><strong>Al&lt;i&gt;ce</strong> ${said}</p>`);
  expect(posted()).toEqual({
    ...before,
    content: `<p><strong>${word}</strong> <em><strong>Al&lt;i&gt;ce</strong> ${said}</em></p>`,
    components: [{ name: CHECK_ROLL_COMPONENT, props: { value: 5, rolls: [FAIL], keptIndex: 0, outcome: "failure", takenBack: true } }],
    edits: 1,
  });
});

test("both cards of a rest are marked, and no link previews are looked up", async () => {
  const { create, roll, takeBack, posted, ctx } = await setup(4, 2);
  await create();
  const { rollId } = await roll(STRETCH);
  const { edit } = ctx.messages;
  const options: unknown[] = [];
  ctx.messages.edit = (id, content, given) => (options.push(given), edit(id, content, given));
  await takeBack(rollId);
  expect(posted().components).toMatchObject([
    { name: DICE_ROLL_COMPONENT, props: { pool: "hp", total: 4, takenBack: true } },
    { name: DICE_ROLL_COMPONENT, props: { pool: "wp", total: 2, takenBack: true } },
  ]);
  expect(options).toEqual([{ previews: false }]);
});

test("with the message deleted the values go back all the same, and the answer and the log say it was not marked", async () => {
  const { create, roll, takeBack, storedOf, messages, errors } = await setup(4, 2);
  const character = await create();
  const before = storedOf(character);
  const { rollId } = await roll(STRETCH);
  messages.clear();
  expect(await takeBack(rollId)).toEqual({ kept: [], marked: false });
  expect([storedOf(character), errors.length]).toEqual([before, 1]);
});

test("a rest whose message never reached the channel can be taken back", async () => {
  const { create, roll, takeBack, storedOf, ctx } = await setup(4, 2);
  const character = await create();
  const before = storedOf(character);
  ctx.messages.send = () => Promise.reject(new Error("channel gone"));
  const { rollId } = await roll(STRETCH);
  expect(await takeBack(rollId)).toEqual(DONE);
  expect(storedOf(character)).toEqual(before);
});

test("without an open channel a roll can be taken back; the host asks for the roll permission", async () => {
  const { create, roll, takeBack, policies } = await setup(FAIL);
  await create();
  const { rollId } = await roll(SKILL);
  expect(await takeBack(rollId, { ...player, channelId: undefined })).toEqual(DONE);
  expect(policies.get("action:roll")?.requiresPermission).toBe(ROLL_PERMISSION);
});

type Stage = Awaited<ReturnType<typeof setup>>;
test.each<[string, (stage: Stage, rollId: string, character: CharacterView) => Promise<{ rollId?: string; invoker?: TInvokerContext } | void>]>([
  ["another player's roll", async () => ({ invoker: other })],
  ["a player's roll by the game master", async () => ({ invoker: gm })],
  ["an unknown roll", async () => ({ rollId: crypto.randomUUID() })],
  ["a roll before the last one", async ({ roll }) => void (await roll(DAMAGE))],
  ["a roll before dice notation", async ({ call }) => void (await call("roll", { kind: "dice", notation: "d6" }))],
  ["a roll before a rest", async ({ roll }) => void (await roll(SHIFT))],
  ["a roll already taken back", async ({ takeBack }, rollId) => void (await takeBack(rollId))],
  ["a roll of a character no longer active", async ({ create, call }) => void (await call("char.setActive", { characterId: (await create()).id }))],
  ["a roll with no character active any more", async ({ call }) => void (await call("char.setActive", { characterId: null }))],
  [
    "a roll from before a change of character and back",
    async ({ create, call }, _rollId, { id }) => {
      await call("char.setActive", { characterId: (await create()).id });
      await call("char.setActive", { characterId: id });
    },
  ],
  ["a roll of a deleted character", async ({ call }, _rollId, { id }) => void (await call("char.delete", { characterId: id }, gm))],
])("%s is refused and changes nothing", async (_what, then) => {
  const stage = await setup(DRAGON, 4, 4, 4);
  const character = await stage.create();
  await stage.create({}, other);
  const { rollId } = await stage.roll(SKILL);
  const asked = await then(stage, rollId, character);
  const before = stage.traces();
  expect(await refusal(stage.takeBack(asked?.rollId ?? rollId, asked?.invoker))).toBe(ROLL_NOT_LAST);
  expect(stage.traces()).toEqual(before);
});

test("the refusal comes in the caller's language and the sheet knows it in both", async () => {
  const { takeBack, userData } = await setup();
  const english = await refusal(takeBack("x"));
  userData.set(PLAYER, { language: "de" });
  const german = await refusal(takeBack("x"));
  expect(german).toStartWith("ROLL_NOT_LAST: Dieser Wurf lässt sich nicht mehr zurücknehmen.");
  expect([isNotLast(english), isNotLast(german), isNotLast(ROLL_NO_PUSH)]).toEqual([true, true, false]);
});

test.each([[undefined], [5], [["x"]], [null]])("a roll named by %p is a bad payload", async (rollId) => {
  const { takeBack } = await setup();
  expect(await refusal(takeBack(rollId))).toStartWith("ROLL_BAD_PAYLOAD: ");
});

test("/roll and /check leave the last roll from the sheet to take back", async () => {
  const { create, roll, takeBack, commands } = await setup(DRAGON, 4, 4);
  await create();
  const { rollId } = await roll(SKILL);
  await commands.get("roll")!.executes(player, { term: "d6" });
  await commands.get("check")!.executes(player, { value: "12" });
  expect(await takeBack(rollId)).toEqual(DONE);
});

test("each player takes back their own last roll", async () => {
  const { create, roll, takeBack, storedOf } = await setup(DRAGON, DRAGON);
  const [mine, theirs] = [await create(), await create({}, other)];
  const { rollId } = await roll(SKILL);
  await roll(SKILL, other);
  expect(await takeBack(rollId)).toEqual(DONE);
  expect([storedOf(mine), storedOf(theirs)].map(({ skills }) => skills[0]!.advancement)).toEqual([false, true]);
});

test("asked twice at the same moment, a roll is taken back once", async () => {
  const { create, roll, takeBack, storedOf, posted, byGm } = await setup(4, 2);
  const character = await create();
  const { rollId } = await roll(STRETCH);
  const answers = await Promise.all([refusal(takeBack(rollId)), refusal(takeBack(rollId)), refusal(takeBack(rollId))]);
  expect(answers.sort()).toEqual([ROLL_NOT_LAST, ROLL_NOT_LAST, "resolved"]);
  expect([storedOf(character).hp.current, posted().edits]).toEqual([3, 1]);
  await byGm(character, { hp: { current: 7 } });
  expect(await refusal(takeBack(rollId))).toBe(ROLL_NOT_LAST);
  expect(storedOf(character).hp.current).toBe(7);
});

test("beside a new roll at the same moment only the roll meant is taken back", async () => {
  const { create, roll, takeBack, storedOf, messages } = await setup(4, 2, DRAGON);
  const character = await create();
  const { rollId } = await roll(STRETCH);
  const [asked, next] = await Promise.all([refusal(takeBack(rollId)), roll(SKILL)]);
  expect(["resolved", ROLL_NOT_LAST]).toContain(asked);
  const edits = [...messages.values()].map((message) => message.edits);
  expect([storedOf(character).skills[0]!.advancement, edits]).toEqual([true, [asked === "resolved" ? 1 : 0, 0]]);
  // The new roll is the last one now.
  expect(await takeBack(next.rollId)).toEqual(DONE);
  expect(storedOf(character).skills[0]!.advancement).toBe(false);
});

test("a roll whose character was switched while it was on its way to the channel is not taken back", async () => {
  const { create, roll, takeBack, call, ctx, storedOf } = await setup(DRAGON);
  const character = await create();
  const next = await create();
  const { send } = ctx.messages;
  ctx.messages.send = async (...args) => (await call("char.setActive", { characterId: next.id }), send(...args));
  const { rollId } = await roll(SKILL);
  expect(await refusal(takeBack(rollId))).toBe(ROLL_NOT_LAST);
  expect(storedOf(character).skills[0]!.advancement).toBe(true);
});

test("a character deleted while the request waits is refused", async () => {
  const { create, roll, takeBack, stored, queue, posted } = await setup(4, 2);
  const character = await create();
  const { rollId } = await roll(STRETCH);
  void queue.run(PLAYER, async () => {
    await Bun.sleep(20);
    stored.delete(`char:${character.id}`);
  });
  expect(await refusal(takeBack(rollId))).toBe(ROLL_NOT_LAST);
  expect(posted().edits).toBe(0);
});

test("when the values cannot be saved nothing is marked, and the player can try again", async () => {
  const { create, roll, takeBack, storedOf, posted, ctx } = await setup(4, 2);
  const character = await create();
  const { rollId } = await roll(STRETCH);
  const { set } = ctx.storage;
  ctx.storage.set = () => Promise.reject(new Error("disk full"));
  expect([await refusal(takeBack(rollId)), posted().edits]).toEqual(["disk full", 0]);
  ctx.storage.set = set;
  expect(await takeBack(rollId)).toEqual(DONE);
  expect(storedOf(character).hp.current).toBe(3);
});

test("after a push is taken back the failed check can be pushed again with another condition, and that push taken back too", async () => {
  const { create, roll, takeBack, storedOf } = await setup(FAIL, 3, 4);
  const character = await create({ conditions: {} });
  await roll(SKILL);
  await takeBack((await roll(PUSH)).rollId);
  const again = await roll({ kind: "push", condition: "sickly" });
  expect(again).toMatchObject({ value: 5, rolls: [4], outcome: "success" });
  expect(storedOf(character).conditions).toMatchObject({ angry: false, sickly: true });
  expect(await takeBack(again.rollId)).toEqual(DONE);
  expect(storedOf(character).conditions.sickly).toBe(false);
});

test("a failed check taken back cannot be pushed", async () => {
  const { create, roll, takeBack, traces } = await setup(FAIL);
  await create();
  await takeBack((await roll(SKILL)).rollId);
  const before = traces();
  expect(await refusal(roll(PUSH))).toBe(ROLL_NO_PUSH);
  expect(traces()).toEqual(before);
});

test("while a push of it is on its way a failed check is not taken back", async () => {
  const { create, roll, takeBack, messages } = await setup(FAIL, 3);
  await create();
  const { rollId } = await roll(SKILL);
  const [asked, pushed] = await Promise.all([refusal(takeBack(rollId)), roll(PUSH)]);
  expect([asked, [...messages.values()].map(({ edits }) => edits)]).toEqual([ROLL_NOT_LAST, [0, 0]]);
  expect(await takeBack(pushed.rollId)).toEqual(DONE);
});

test("a roll made while a push is being taken back leaves no failed check to push", async () => {
  const { create, roll, takeBack, ctx } = await setup(FAIL, 3, 4);
  await create();
  await roll(SKILL);
  const { rollId } = await roll(PUSH);
  const { set } = ctx.storage;
  ctx.storage.set = async (...args) => {
    ctx.storage.set = set;
    await roll(SKILL);
    return set(...args);
  };
  await takeBack(rollId);
  expect(await refusal(roll({ kind: "push", condition: "sickly" }))).toBe(ROLL_NO_PUSH);
});
