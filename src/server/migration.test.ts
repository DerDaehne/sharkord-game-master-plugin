import { expect, test } from "bun:test";
import type { PluginContext, TInvokerContext } from "@sharkord/plugin-sdk";
import {
  CHARACTER_SCHEMA_VERSION,
  OWNER_ROLE_ID,
  type Ability,
  type Character,
  type CharacterPush,
  type CharacterView,
  type GameMasterContract,
  type InitiativeProps,
  type VoiceStateEntry,
} from "../contract";
import type { CheckResult } from "../dice/check";
import type { RollDie } from "../dice/dice";
import { applyPatch, newCharacter, readStoredCharacter } from "./character-schema";
import { registerCharacters } from "./characters";
import { registerCombat } from "./combat";
import { fakeContext } from "./fake-context";
import { PLUGIN_PERMISSIONS } from "./rights";
import { registerRoll } from "./roll";
import { createWriteQueue } from "./write-queue";

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const part of Object.values(value)) deepFreeze(part);
    Object.freeze(value);
  }
  return value;
}

// The data model's example record as a plugin of schema version 1 stored it, written out rather
// than built from today's defaults, so it stays version 1 whatever the schema becomes.
const V1 = deepFreeze({
  "schemaVersion":1,"id":"7:3f1c2a9e-8b4d-4e21-9c6a-2d5f0b7e1a44","ownerUserId":7,
  "name":"Ylva Grünwald","kin":"Mensch","profession":"Jägerin","age":"erwachsen",
  "weakness":"Traut niemandem, der in Städten aufgewachsen ist.","memento":"Ein abgegriffener Knochenanhänger ihrer Großmutter.",
  "attributes":{"STR":12,"CON":14,"AGL":15,"INT":10,"WIL":11,"CHA":8},
  "conditions":{"exhausted":false,"sickly":false,"dazed":true,"angry":false,"scared":false,"disheartened":false},
  "hp":{"current":9,"max":14},"wp":{"current":11,"max":11},"movement":10,"damageBonus":{"STR":"none","AGL":"d4"},
  "skills":[
  {"name":"Wahrnehmung","attribute":"INT","value":12,"trained":true,"advancement":false},
  {"name":"Schleichen","attribute":"AGL","value":14,"trained":true,"advancement":true},
  {"name":"Klettern","attribute":"STR","value":6,"trained":false,"advancement":false},
  {"name":"Schwimmen","attribute":"AGL","value":7,"trained":false,"advancement":false},
  {"name":"Heilkunde","attribute":"INT","value":5,"trained":false,"advancement":false},
  {"name":"Überreden","attribute":"CHA","value":4,"trained":false,"advancement":false},
  {"name":"Feilschen","attribute":"CHA","value":4,"trained":false,"advancement":false},
  {"name":"Spurenlesen","attribute":"INT","value":12,"trained":true,"advancement":false},
  {"name":"Reiten","attribute":"AGL","value":7,"trained":false,"advancement":false},
  {"name":"Springen","attribute":"AGL","value":7,"trained":false,"advancement":false},
  {"name":"Ausweichen","attribute":"AGL","value":14,"trained":true,"advancement":false},
  {"name":"Handwerk","attribute":"STR","value":6,"trained":false,"advancement":false},
  {"name":"Sagenkunde","attribute":"INT","value":5,"trained":false,"advancement":false},
  {"name":"Sprachen","attribute":"INT","value":5,"trained":false,"advancement":false},
  {"name":"Fingerfertigkeit","attribute":"AGL","value":7,"trained":false,"advancement":false},
  {"name":"Jagen und Fischen","attribute":"AGL","value":14,"trained":true,"advancement":true},
  {"name":"Täuschen","attribute":"WIL","value":5,"trained":false,"advancement":false},
  {"name":"Einschüchtern","attribute":"WIL","value":5,"trained":false,"advancement":false},
  {"name":"Bögen","attribute":"AGL","value":14,"trained":true,"advancement":false},
  {"name":"Messer","attribute":"AGL","value":7,"trained":false,"advancement":false}],
  "weapons":[
  {"name":"Langbogen","grip":"2h","range":"100","damage":"d12","durability":6,"features":"Sehne im Winter gewechselt, 18 Pfeile im Köcher"},
  {"name":"Jagdmesser","grip":"1h","range":"2","damage":"d8","durability":9,"features":"Auch zum Häuten"},
  {"name":"Speer","grip":"2h","range":"4","damage":"d10","durability":9,"features":"Kann geworfen werden"}],
  "armor":{"name":"Lederwams","rating":1},"helmet":{"name":"Lederkappe","rating":1},
  "gear":[
  {"name":"Seil, 10 m","quantity":1},{"name":"Fackel","quantity":3},{"name":"Zunderkästchen","quantity":1},
  {"name":"Proviant (Tagesration)","quantity":5},{"name":"Wasserschlauch","quantity":1},{"name":"Schlafsack","quantity":1},
  {"name":"Kräuterbeutel","quantity":2},{"name":"Fallenschnur","quantity":4},{"name":"Wetzstein","quantity":1},
  {"name":"Karte der Nordmark","quantity":1},{"name":"Kerze","quantity":6},{"name":"Kochtopf","quantity":1}],
  "coins":{"gold":2,"silver":37,"copper":115},
  "notes":"Sitzung 1: Mit Brann und Ostrid am Grenzposten angekommen. Der Hauptmann schuldet uns 20 Silber für die Wölfe.\nSitzung 2: Im Moor eine verfallene Kapelle gefunden; die Tür ist mit einem Schloss gesichert, das keiner von uns öffnen konnte. Ostrid glaubt, der Schlüssel liegt beim Fährmann.\nSitzung 3: Fährmann bestochen (5 Silber). Er erzählt von Lichtern über dem Wasser in mondlosen Nächten. Brann ist seitdem nervös.\nOffene Fragen: Wer hat die Wölfe gefüttert? Warum fehlt im Dorf jeder dritte Hund? Was bedeutet das Zeichen über der Kapellentür (drei Kreise, ein Strich)?\nKontakte: Wirtin Hedda (freundlich, weiß viel), Schmied Ulrik (schuldet Ylva einen Gefallen), Priesterin Mareike (misstrauisch).\nZiele: Großmutters Grab im Nordwald besuchen; einen besseren Bogen kaufen, sobald genug Gold da ist; herausfinden, wer im Moor Fallen auslegt, die nicht von ihr stammen."
});
const V1_TEXT = JSON.stringify(V1);
// The same record as a plugin of schema version 2 stored it: with abilities and without death rolls.
const V2_ABILITY: Ability = { "name": "Scharfe Sinne", "kind": "innate", "wpCost": "3" };
const V2_TEXT = JSON.stringify({ ...V1, "schemaVersion": 2, "abilities": [V2_ABILITY] });
const NO_DEATH_ROLLS = { successes: 0, failures: 0 };
// [version, the stored text, the abilities it reads with]
const OLD_RECORDS: [number, string, Ability[]][] = [
  [1, V1_TEXT, []],
  [2, V2_TEXT, [V2_ABILITY]],
];
const ID = V1.id;
const KEY = `char:${ID}`;
const OWNER = 1;
const ALICE = V1.ownerUserId;
const VOICE = 20;
const CHANNEL = 3;
const INVALID = "This character's stored data is invalid. Ask the game master to delete it.";
const NEWER = "This character was saved by a newer plugin version. Update the plugin.";

/** The character, roll and combat parts of the plugin over a store that holds `record` as Alice's active character. */
async function setup(record: string, rollDie: RollDie = () => 10) {
  const users = [
    { id: OWNER, roleIds: [OWNER_ROLE_ID], name: "Owner" },
    { id: ALICE, roleIds: [2], name: "Alice" },
  ];
  const fake = fakeContext({ users, gmRole: 0, voice: new Map([[VOICE, [OWNER, ALICE]]]) });
  const { ctx } = fake;
  const queue = createWriteQueue();
  ctx.permissions.register(PLUGIN_PERMISSIONS);
  const characters = await registerCharacters(ctx, queue);
  registerRoll(ctx, characters, rollDie);
  registerCombat(ctx, queue, characters, () => 0);
  fake.stored.set(KEY, record);
  fake.stored.set(`active:${ALICE}`, JSON.stringify(ID));
  const invoker = (userId: number): TInvokerContext => ({ userId, source: "chat", locale: "en", channelId: CHANNEL, currentVoiceChannelId: VOICE });
  const call = (name: string, userId: number, payload?: unknown) => fake.actions.get(name)!(invoker(userId), payload);
  const startCombat = () => fake.commands.get("combat")!.executes(invoker(OWNER), { sub: "start" });
  const storedRecord = () => JSON.parse(fake.stored.get(KEY)!) as Character;
  return { ...fake, characters, call, startCombat, storedRecord };
}

function rejection(attempt: () => unknown): string {
  try {
    attempt();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("NOT_REJECTED: the attempt was accepted");
}

const withoutVersion = ({ schemaVersion: _, ...rest }: Record<string, unknown>) => rest;

test("the fixture is the data model's example of schema version 1, 4 151 bytes long", () => {
  expect([V1.schemaVersion, Buffer.byteLength(V1_TEXT), "abilities" in V1]).toEqual([1, 4151, false]);
});

test("a version 1 record reads as the current version with an empty ability list, no death rolls and every other field as stored", () => {
  const read = readStoredCharacter(JSON.parse(V1_TEXT), ID);
  const { abilities, deathRolls, ...rest } = read;

  expect([read.schemaVersion, abilities, deathRolls]).toEqual([CHARACTER_SCHEMA_VERSION, [], NO_DEATH_ROLLS]);
  expect(withoutVersion(rest)).toEqual(withoutVersion(JSON.parse(V1_TEXT)));
});

test("a version 2 record reads as the current version with no death rolls and every other field as stored, its abilities included", () => {
  const read = readStoredCharacter(JSON.parse(V2_TEXT), ID);
  const { deathRolls, ...rest } = read;

  expect([read.schemaVersion, deathRolls]).toEqual([CHARACTER_SCHEMA_VERSION, NO_DEATH_ROLLS]);
  expect(rest.abilities).toEqual([V2_ABILITY]);
  expect(withoutVersion(rest)).toEqual(withoutVersion(JSON.parse(V2_TEXT)));
});

test.each(OLD_RECORDS)("reading a deep-frozen version %i record throws nothing and leaves it as it was", (_, text, abilities) => {
  const frozen = deepFreeze(JSON.parse(text));

  const read = readStoredCharacter(frozen, ID);

  expect([read.schemaVersion, read.abilities.length, JSON.stringify(frozen) === text]).toEqual([CHARACTER_SCHEMA_VERSION, abilities.length, true]);
});

test("two read records share no ability list, so a change to one cannot reach the other", () => {
  const first = readStoredCharacter(JSON.parse(V1_TEXT), ID);
  const second = readStoredCharacter(JSON.parse(V1_TEXT), ID);

  expect(first.abilities === second.abilities).toBe(false);
});

test.each(OLD_RECORDS)("two read version %i records share no death rolls, so a change to one cannot reach the other", (_, text) => {
  const first = readStoredCharacter(JSON.parse(text), ID);
  const second = readStoredCharacter(JSON.parse(text), ID);

  expect(first.deathRolls === second.deathRolls).toBe(false);
});

// Everything but the version is a valid record of the current schema, so only the version can fail it.
const currentShape = { ...JSON.parse(V1_TEXT), abilities: [], deathRolls: NO_DEATH_ROLLS };

test("the shape the version tests start from is readable with the current version", () => {
  expect(readStoredCharacter({ ...currentShape, schemaVersion: CHARACTER_SCHEMA_VERSION }, ID).name).toBe(V1.name);
});

test.each([
  ["0", 0],
  ["a negative one", -1],
  ["a fraction", 1.5],
  ["the text 1", "1"],
  ["the text 2", "2"],
  ["NaN", Number.NaN],
  ["null", null],
])("a stored record with version %s is invalid, not migrated and not newer", (_, version) => {
  expect(rejection(() => readStoredCharacter({ ...currentShape, schemaVersion: version }, ID))).toBe(INVALID);
});

test("a stored record without a version is invalid", () => {
  expect(rejection(() => readStoredCharacter(withoutVersion(currentShape), ID))).toBe(INVALID);
});

test("a stored record of the version after the current one is refused as saved by a newer plugin", () => {
  expect(rejection(() => readStoredCharacter({ ...currentShape, schemaVersion: CHARACTER_SCHEMA_VERSION + 1 }, ID))).toBe(NEWER);
});

test.each(OLD_RECORDS)("a version %i record with an unknown field stays invalid after the migration", (_, text) => {
  expect(rejection(() => readStoredCharacter({ ...JSON.parse(text), mood: "grim" }, ID))).toBe(INVALID);
});

test.each(OLD_RECORDS)("a stored version %i character arrives as the current version on every read path, and reading writes nothing", async (_, text, abilities) => {
  const { call, startCombat, stored, pushes } = await setup(text);
  const asRead = (character: Character | undefined): unknown[] => [character?.schemaVersion, character?.abilities, character?.deathRolls, character?.name];

  const mine = (await call("char.listMine", ALICE)) as CharacterView[];
  const got = (await call("char.get", ALICE, { characterId: ID })) as CharacterView;
  const party = (await call("char.listParty", OWNER, { voiceOnly: false })) as CharacterView[];
  const atTable = (await call("char.listParty", OWNER, { voiceOnly: true })) as CharacterView[];
  await call("char.setActive", ALICE, { characterId: ID });
  const states = (await call("char.voiceState", ALICE, { channelId: VOICE })) as VoiceStateEntry[];
  const check = (await call("roll", ALICE, { kind: "skill", skillIndex: 0 })) as CheckResult;
  await startCombat();

  const current = [CHARACTER_SCHEMA_VERSION, abilities, NO_DEATH_ROLLS, "Ylva Grünwald"];
  expect([mine, party, atTable].map((list) => list.map(asRead))).toEqual([[current], [current], [current]]);
  expect(asRead(got)).toEqual(current);
  const voicePushes = pushes.map(({ data }) => data).filter((data): data is Extract<CharacterPush, { type: "voiceState" }> => data.type === "voiceState");
  expect(voicePushes.map((data) => data.state?.name)).toEqual(["Ylva Grünwald"]);
  expect(states.map(({ state }) => state.name)).toEqual(["Ylva Grünwald"]);
  expect([check.value, check.outcome]).toEqual([12, "success"]);
  const combat = JSON.parse(stored.get(`combat:${CHANNEL}`)!) as InitiativeProps;
  expect(combat.participants.map(({ name }) => name)).toEqual(["Ylva Grünwald"]);
  expect(stored.get(KEY) === text).toBe(true);
});

const asStored = (character: Character): unknown[] => [character.schemaVersion, character.abilities, character.deathRolls, character.notes];

test.each(OLD_RECORDS)("an update of a version %i character stores it as the current version with its abilities and no death rolls", async (_, text, abilities) => {
  const { call, storedRecord } = await setup(text);

  const updated = (await call("char.update", ALICE, { characterId: ID, patch: { notes: "Sitzung 4." } })) as CharacterView;

  const current = [CHARACTER_SCHEMA_VERSION, abilities, NO_DEATH_ROLLS, "Sitzung 4."];
  expect(asStored(updated)).toEqual(current);
  expect(asStored(storedRecord())).toEqual(current);
});

test.each(OLD_RECORDS)("a change the server writes itself, the advancement mark of a dragon, stores a version %i character as the current version", async (_, text, abilities) => {
  const { call, storedRecord } = await setup(text, () => 1);

  const check = (await call("roll", ALICE, { kind: "skill", skillIndex: 0 })) as CheckResult;

  expect(check.outcome).toBe("dragon");
  expect(asStored(storedRecord())).toEqual([CHARACTER_SCHEMA_VERSION, abilities, NO_DEATH_ROLLS, V1.notes]);
  expect(storedRecord().skills[0]!.advancement).toBe(true);
});

test.each(OLD_RECORDS)("joining voice with a version %i active character pushes its public state", async (_, text) => {
  const { events, pushes } = await setup(text);
  await events.get("user:joined_voice")!({ userId: ALICE, channelId: VOICE });
  const names = pushes.flatMap(({ to, data }) => (to === "voice" && data.type === "voiceState" ? [data.state?.name ?? null] : []));
  expect(names).toEqual(["Ylva Grünwald"]);
});

test.each(["abilities", "deathRolls"])("a stored record of the current version without %s is invalid", (field) => {
  const { [field]: _, ...incomplete } = { ...currentShape, schemaVersion: CHARACTER_SCHEMA_VERSION };
  expect(rejection(() => readStoredCharacter(incomplete, ID))).toBe(INVALID);
});

test("a stored death roll count above 3 is reported by every action that reads or writes it, and stays as stored", async () => {
  const text = JSON.stringify({ ...currentShape, schemaVersion: CHARACTER_SCHEMA_VERSION, hp: { current: 0, max: 14 }, deathRolls: { successes: 0, failures: 4 } });
  const { call, characters, errors, stored } = await setup(text);
  const outcome = (attempt: Promise<unknown>) => attempt.then(() => "accepted", (error: Error) => error.message);

  const refusals = [
    await outcome(call("char.get", ALICE, { characterId: ID }) as Promise<unknown>),
    await outcome(call("char.update", ALICE, { characterId: ID, patch: { hp: { current: 5 } } }) as Promise<unknown>),
    await outcome(characters.changeCharacter(ID, () => ({ notes: "x" }))),
  ];
  const loggedBefore = errors.length;
  const mine = await call("char.listMine", ALICE, {});

  expect(refusals).toEqual([INVALID, INVALID, INVALID]);
  expect([mine, errors.length > loggedBefore]).toEqual([[], true]);
  expect(stored.get(KEY) === text).toBe(true);
});

test("reading does not reset death rolls stored with HP above 0", () => {
  const stored = { ...currentShape, schemaVersion: CHARACTER_SCHEMA_VERSION, hp: { current: 5, max: 14 }, deathRolls: { successes: 1, failures: 2 } };
  expect(readStoredCharacter(stored, ID).deathRolls).toEqual({ successes: 1, failures: 2 });
});

test.each(OLD_RECORDS)("an update that a version %i character refuses leaves its stored text as it was", async (_, text) => {
  const { call, stored } = await setup(text);

  const refusal = await call("char.update", ALICE, { characterId: ID, patch: { deathRolls: { failures: 9 } } }).then(() => "accepted", (error: Error) => error.message);

  expect(refusal).toBe("deathRolls.failures: Must be a whole number from 0 to 3.");
  expect(stored.get(KEY) === text).toBe(true);
});

test("a record of a newer version is refused by every action that would write it and stays as stored", async () => {
  const newer = JSON.stringify({ ...currentShape, schemaVersion: CHARACTER_SCHEMA_VERSION + 1 });
  const { call, characters, stored } = await setup(newer);
  const outcome = (attempt: Promise<unknown>) => attempt.then(() => "accepted", (error: Error) => error.message);

  const update = await outcome(call("char.update", ALICE, { characterId: ID, patch: { notes: "x" } }) as Promise<unknown>);
  const change = await outcome(characters.changeCharacter(ID, () => ({ notes: "x" })));

  expect([update, change]).toEqual([NEWER, NEWER]);
  expect(stored.get(KEY) === newer).toBe(true);
});

test("a line break in an ability's name or WP cost is refused", () => {
  const ability = { name: "Keen nose", kind: "innate", wpCost: "" };
  const refusal = (part: object) => rejection(() => applyPatch(newCharacter(ID, ALICE), { name: "Ylva", abilities: [{ ...ability, ...part }] }));
  expect([refusal({ name: "a\nb" }), refusal({ wpCost: "1\n2" })]).toEqual([
    "abilities[0].name: Contains characters that are not allowed.",
    "abilities[0].wpCost: Contains characters that are not allowed.",
  ]);
});
