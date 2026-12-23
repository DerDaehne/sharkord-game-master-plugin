import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { ATTRIBUTE_CONDITION, ATTRIBUTE_KEYS, CHECK_ROLL_COMPONENT, type AttributeKey, type CharacterPatch, type CharacterView, type CheckMode, type ConditionKey, type DeathRolls } from "../contract";
import type { CheckResult } from "../dice/check";
import { registerCharacters } from "./characters";
import { cardOf, fakeContext } from "./fake-context";
import { PLUGIN_PERMISSIONS } from "./rights";
import { registerRoll } from "./roll";
import { createWriteQueue } from "./write-queue";

const PLAYER = 7;
const GM = 9;
const GM_ROLE = 5;
const player: TInvokerContext = { userId: PLAYER, source: "api", locale: "en", channelId: 3 };

/** The real character and roll actions; the dice show `faces` in order, and one too many throws. */
async function setup(...faces: number[]) {
  const users = [
    { id: PLAYER, roleIds: [2], name: "Alice" },
    { id: GM, roleIds: [GM_ROLE], name: "Gwen" },
  ];
  const fake = fakeContext({ users, gmRole: GM_ROLE, slowStorage: true });
  fake.ctx.permissions.register(PLUGIN_PERMISSIONS);
  registerRoll(fake.ctx, await registerCharacters(fake.ctx, createWriteQueue()), () => {
    const face = faces.shift();
    if (face === undefined) throw new Error("the test die ran out of faces");
    return face;
  });
  const call = (name: string, payload: unknown) => fake.actions.get(name)!(player, payload);
  const roll = (payload: object) => call("roll", payload) as Promise<CheckResult>;
  /** a character with these conditions and one skill of 14 based on `attribute` */
  const create = async (conditions: ConditionKey[], attribute: AttributeKey = "AGL", patch: CharacterPatch = {}) =>
    (await call("char.create", {
      name: "Ylva",
      attributes: { STR: 10, CON: 14, AGL: 10, INT: 10, WIL: 10, CHA: 10 },
      conditions: Object.fromEntries(conditions.map((key) => [key, true])),
      skills: [{ name: "Sneaking", attribute, value: 14, trained: false, advancement: false }],
      ...patch,
    })) as CharacterView;
  const setCondition = ({ id }: CharacterView, condition: ConditionKey, active: boolean) => call("char.update", { characterId: id, patch: { conditions: { [condition]: active } } });
  const storedDeathRolls = ({ id }: CharacterView) => (JSON.parse(fake.stored.get(`char:${id}`)!) as { deathRolls: DeathRolls }).deathRolls;
  const posted = () => [...fake.messages.values()].at(-1)!;
  return { ...fake, faces, roll, create, setCondition, storedDeathRolls, posted };
}

const SKILL = { kind: "skill", skillIndex: 0 };
const DEATH_ROLL = { kind: "deathRoll" };
const push = (condition: ConditionKey) => ({ kind: "push", condition });

test.each<[string, CheckMode | undefined, number[], number, string]>([
  ["en", undefined, [3, 15], 1, "rolled Sneaking against 14 with a bane from Dazed: 3 and 15, kept 15. <strong>Failure.</strong>"],
  ["en", "bane", [15, 3, 7], 0, "rolled Sneaking against 14 with two banes, one from Dazed: 15, 3 and 7, kept 15. <strong>Failure.</strong>"],
  ["en", "boon", [7], 0, "rolled Sneaking against 14, boon and bane from Dazed cancel: 7. <strong>Success.</strong>"],
  ["de", undefined, [3, 15], 1, "würfelt Sneaking gegen 14 mit einem Nachteil durch Benommen: 3 und 15, behalten 15. <strong>Fehlschlag.</strong>"],
  ["de", "bane", [15, 3, 7], 0, "würfelt Sneaking gegen 14 mit zwei Nachteilen, einer durch Benommen: 15, 3 und 7, behalten 15. <strong>Fehlschlag.</strong>"],
  ["de", "boon", [7], 0, "würfelt Sneaking gegen 14, Vorteil und Nachteil durch Benommen heben sich auf: 7. <strong>Erfolg.</strong>"],
])("in %s a skill of a dazed character, rolled with the choice %p, shows %j and gives the reason", async (language, mode, dice, keptIndex, sentence) => {
  const { create, roll, posted, settings, faces } = await setup(...dice);
  settings.language = language;
  await create(["dazed"]);
  const answer = await roll({ ...SKILL, mode });
  expect(answer).toMatchObject({ value: 14, rolls: dice, keptIndex });
  expect([answer.mode, faces.length]).toEqual([dice.length === 1 ? undefined : "bane", 0]);
  expect(posted()).toMatchObject({ content: `<p><strong>Alice</strong> ${sentence}</p>`, components: [{ name: CHECK_ROLL_COMPONENT, props: cardOf(answer) }] });
});

test.each([...ATTRIBUTE_KEYS])("a skill based on %s gets a bane from that attribute's condition, and none from the five others together", async (attribute) => {
  const own = ATTRIBUTE_CONDITION[attribute];
  const banes = await setup(3, 15);
  await banes.create([own], attribute);
  expect((await banes.roll(SKILL)).rolls).toEqual([3, 15]);

  const none = await setup(9);
  await none.create(ATTRIBUTE_KEYS.map((key) => ATTRIBUTE_CONDITION[key]).filter((key) => key !== own), attribute);
  expect((await none.roll(SKILL)).rolls).toEqual([9]);
  expect(none.posted().content).toBe("<p><strong>Alice</strong> rolled Sneaking against 14: 9. <strong>Success.</strong></p>");
});

test("the condition counts as it is saved when the roll comes, not as it was at an earlier one", async () => {
  const { create, roll, setCondition } = await setup(9, 9, 9, 9);
  const character = await create([]);
  const dice = [(await roll(SKILL)).rolls.length];
  await setCondition(character, "dazed", true);
  dice.push((await roll(SKILL)).rolls.length);
  await setCondition(character, "dazed", false);
  dice.push((await roll(SKILL)).rolls.length);
  expect(dice).toEqual([1, 2, 1]);
});

test.each<[CheckMode | undefined, number[], string, DeathRolls]>([
  [undefined, [1, 15], "with a bane from Sickly: 1 and 15, kept 15. <strong>Failure.</strong>", { successes: 0, failures: 1 }],
  ["bane", [2, 20, 9], "with two banes, one from Sickly: 2, 20 and 9, kept 20. <strong>Demon, two failures.</strong>", { successes: 0, failures: 2 }],
])("a death roll of a sickly character with the choice %p shows %j and counts the die it kept", async (mode, dice, sentence, counted) => {
  const { create, roll, posted, storedDeathRolls } = await setup(...dice);
  const character = await create(["sickly"], "AGL", { hp: { current: 0, max: 14 } });
  expect(await roll({ ...DEATH_ROLL, mode })).toMatchObject({ mode: "bane", rolls: dice });
  expect(posted().content).toBe(`<p><strong>Alice</strong> rolled a death roll against CON 14 ${sentence}</p>`);
  expect(storedDeathRolls(character)).toEqual(counted);
});

test("a death roll with a boon and Sickly rolls one die, and another condition gives it no bane", async () => {
  const cancelled = await setup(9);
  await cancelled.create(["sickly"], "AGL", { hp: { current: 0, max: 14 } });
  await cancelled.roll({ ...DEATH_ROLL, mode: "boon" });
  expect(cancelled.posted().content).toBe("<p><strong>Alice</strong> rolled a death roll against CON 14, boon and bane from Sickly cancel: 9. <strong>Success.</strong></p>");

  const dazed = await setup(9);
  await dazed.create(["dazed"], "AGL", { hp: { current: 0, max: 14 } });
  await dazed.roll(DEATH_ROLL);
  expect(dazed.posted().content).toBe("<p><strong>Alice</strong> rolled a death roll against CON 14: 9. <strong>Success.</strong></p>");
});

test.each<[string, CheckMode | undefined, number[], number[], string]>([
  ["en", undefined, [15, 3], [4, 16], "pushed Sneaking, taking Angry, against 14 with a bane from Dazed: 4 and 16, kept 16. <strong>Failure.</strong>"],
  ["en", "bane", [15, 3, 7], [4, 5, 6], "pushed Sneaking, taking Angry, against 14 with two banes, one from Dazed: 4, 5 and 6, kept 6. <strong>Success.</strong>"],
  ["en", "boon", [15], [4], "pushed Sneaking, taking Angry, against 14, boon and bane from Dazed cancel: 4. <strong>Success.</strong>"],
  ["de", undefined, [15, 3], [4, 16], "strapaziert Sneaking, Zustand Wütend, gegen 14 mit einem Nachteil durch Benommen: 4 und 16, behalten 16. <strong>Fehlschlag.</strong>"],
  ["de", "boon", [15], [4], "strapaziert Sneaking, Zustand Wütend, gegen 14, Vorteil und Nachteil durch Benommen heben sich auf: 4. <strong>Erfolg.</strong>"],
])("in %s a push after the choice %p and dice %j rolls %j and repeats the reason, even with the condition gone since", async (language, mode, first, second, sentence) => {
  const { create, roll, setCondition, posted, settings, faces } = await setup(...first, ...second);
  settings.language = language;
  const character = await create(["dazed"]);
  await roll({ ...SKILL, mode });
  await setCondition(character, "dazed", false);
  expect((await roll(push("angry"))).rolls).toEqual(second);
  expect([posted().content, faces.length]).toEqual([`<p><strong>Alice</strong> ${sentence}</p>`, 0]);
});

test("after a roll without a bane the push has none either, whether it takes the skill's condition itself or that came before it", async () => {
  const taken = await setup(15, 9);
  await taken.create([]);
  await taken.roll(SKILL);
  await taken.roll(push("dazed"));
  expect(taken.posted().content).toBe("<p><strong>Alice</strong> pushed Sneaking, taking Dazed, against 14: 9. <strong>Success.</strong></p>");

  const before = await setup(15, 9);
  const character = await before.create([]);
  await before.roll(SKILL);
  await before.setCondition(character, "dazed", true);
  await before.roll(push("angry"));
  expect(before.posted().content).toBe("<p><strong>Alice</strong> pushed Sneaking, taking Angry, against 14: 9. <strong>Success.</strong></p>");
});

test("a reason, a number of dice and conditions in the payload are ignored: only the stored character decides", async () => {
  const more = { dice: 5, reason: "scared", bane: { condition: "scared" }, conditions: { dazed: false } };
  const { create, roll } = await setup(3, 15, 3, 15);
  await create(["dazed", "sickly"], "AGL", { hp: { current: 0, max: 14 } });
  expect((await roll({ ...SKILL, ...more })).rolls).toEqual([3, 15]);
  expect((await roll({ ...DEATH_ROLL, ...more })).rolls).toEqual([3, 15]);

  const free = await setup(9);
  await free.create([]);
  expect((await free.roll({ ...SKILL, ...more, conditions: { dazed: true } })).rolls).toEqual([9]);
});

test.each([false, true])("/check knows no character, so a dazed one's player rolls one die without a reason (secret %p)", async (secret) => {
  const { create, commands, messages, faces } = await setup(9);
  await create(["exhausted", "sickly", "dazed", "angry", "scared", "disheartened"]);
  const answer = await commands.get("check")!.executes({ ...player, source: "chat" }, { value: "14", secret });
  expect([answer, faces.length]).toEqual([secret ? "Check against 14: 9. Success. Only you and the game master see it; a game master who is offline does not get it." : "Check against 14: 9. Success.", 0]);
  expect([...messages.values()].map(({ content }) => content)).toEqual(secret ? [] : ["<p><strong>Alice</strong> rolled a check against 14: 9. <strong>Success.</strong></p>"]);
});
