import { expect, test } from "bun:test";
import type { PluginContext, TInvokerContext } from "@sharkord/plugin-sdk";
import {
  CHARACTER_SCHEMA_VERSION,
  OWNER_ROLE_ID,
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
const ID = V1.id;
const KEY = `char:${ID}`;
const OWNER = 1;
const ALICE = V1.ownerUserId;
const VOICE = 20;
const CHANNEL = 3;
const INVALID = "This character's stored data is invalid. Ask the game master to delete it.";
const NEWER = "This character was saved by a newer plugin version. Update the plugin.";

/** The character, roll and combat parts of the plugin over a store that holds V1 as Alice's active character. */
async function setup(rollDie: RollDie = () => 10) {
  const users = [
    { id: OWNER, roleIds: [OWNER_ROLE_ID], name: "Owner" },
    { id: ALICE, roleIds: [2], name: "Alice" },
  ];
  const fake = fakeContext({ users, gmRole: 0, voice: new Map([[VOICE, [OWNER, ALICE]]]) });
  const permissions = { userCan: async () => true, userCanInChannel: async () => true };
  const ctx = { ...fake.ctx, permissions } as unknown as PluginContext<GameMasterContract>;
  const queue = createWriteQueue();
  const characters = await registerCharacters(ctx, queue);
  registerRoll(ctx, characters, rollDie);
  registerCombat(ctx, queue, characters.gmRoleId, () => 0);
  fake.stored.set(KEY, V1_TEXT);
  fake.stored.set(`active:${ALICE}`, JSON.stringify(ID));
  const invoker = (userId: number): TInvokerContext => ({ userId, source: "chat", locale: "en", channelId: CHANNEL, currentVoiceChannelId: VOICE });
  const call = (name: string, userId: number, payload?: unknown) => fake.actions.get(name)!(invoker(userId), payload);
  const startCombat = () => fake.commands.get("db-combat")!.executes(invoker(OWNER), { sub: "start" });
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

test("a version 1 record reads as the current version with an empty ability list and every other field as stored", () => {
  const read = readStoredCharacter(JSON.parse(V1_TEXT), ID);
  const { abilities, ...rest } = read;

  expect([read.schemaVersion, abilities]).toEqual([2, []]);
  expect(withoutVersion(rest)).toEqual(withoutVersion(JSON.parse(V1_TEXT)));
});

test("reading a deep-frozen version 1 record throws nothing and leaves it as it was", () => {
  const frozen = deepFreeze(JSON.parse(V1_TEXT));

  const read = readStoredCharacter(frozen, ID);

  expect([read.schemaVersion, read.abilities.length, JSON.stringify(frozen) === V1_TEXT]).toEqual([2, 0, true]);
});

test("two read records share no ability list, so a change to one cannot reach the other", () => {
  const first = readStoredCharacter(JSON.parse(V1_TEXT), ID);
  const second = readStoredCharacter(JSON.parse(V1_TEXT), ID);

  expect(first.abilities === second.abilities).toBe(false);
});

// Everything but the version is a valid record of the current schema, so only the version can fail it.
const currentShape = { ...JSON.parse(V1_TEXT), abilities: [] };

test.each([
  ["0", 0],
  ["a negative one", -1],
  ["a fraction", 1.5],
  ["the text 1", "1"],
  ["NaN", Number.NaN],
  ["null", null],
])("a stored record with version %s is invalid, not migrated and not newer", (_, version) => {
  expect(rejection(() => readStoredCharacter({ ...currentShape, schemaVersion: version }, ID))).toBe(INVALID);
});

test("a stored record without a version is invalid", () => {
  expect(rejection(() => readStoredCharacter(withoutVersion(currentShape), ID))).toBe(INVALID);
});

test("a stored record of the version after the current one is refused as saved by a newer plugin", () => {
  expect(CHARACTER_SCHEMA_VERSION + 1).toBe(3);
  expect(rejection(() => readStoredCharacter({ ...currentShape, schemaVersion: CHARACTER_SCHEMA_VERSION + 1 }, ID))).toBe(NEWER);
});

test("a version 1 record with an unknown field stays invalid after the migration", () => {
  expect(rejection(() => readStoredCharacter({ ...JSON.parse(V1_TEXT), mood: "grim" }, ID))).toBe(INVALID);
});

test("a stored version 1 character arrives as the current version on every read path, and reading writes nothing", async () => {
  const { call, startCombat, stored, pushes } = await setup();
  const asRead = (character: Character | undefined): unknown[] => [character?.schemaVersion, character?.abilities, character?.name];

  const mine = (await call("char.listMine", ALICE)) as CharacterView[];
  const got = (await call("char.get", ALICE, { characterId: ID })) as CharacterView;
  const party = (await call("char.listParty", OWNER, { voiceOnly: false })) as CharacterView[];
  const atTable = (await call("char.listParty", OWNER, { voiceOnly: true })) as CharacterView[];
  await call("char.setActive", ALICE, { characterId: ID });
  const states = (await call("char.voiceState", ALICE, { channelId: VOICE })) as VoiceStateEntry[];
  const check = (await call("roll", ALICE, { kind: "skill", skillIndex: 0 })) as CheckResult;
  await startCombat();

  const current = [2, [], "Ylva Grünwald"];
  expect([mine, party, atTable].map((list) => list.map(asRead))).toEqual([[current], [current], [current]]);
  expect(asRead(got)).toEqual(current);
  const voicePushes = pushes.map(({ data }) => data).filter((data): data is Extract<CharacterPush, { type: "voiceState" }> => data.type === "voiceState");
  expect(voicePushes.map((data) => data.state?.name)).toEqual(["Ylva Grünwald"]);
  expect(states.map(({ state }) => state.name)).toEqual(["Ylva Grünwald"]);
  expect([check.value, check.outcome]).toEqual([12, "success"]);
  const combat = JSON.parse(stored.get(`combat:${CHANNEL}`)!) as InitiativeProps;
  expect(combat.participants.map(({ name }) => name)).toEqual(["Ylva Grünwald"]);
  expect(stored.get(KEY) === V1_TEXT).toBe(true);
});

const asStored = (character: Character) => [character.schemaVersion, character.abilities, character.notes];

test("an update of a version 1 character stores it as the current version with its abilities", async () => {
  const { call, storedRecord } = await setup();

  const updated = (await call("char.update", ALICE, { characterId: ID, patch: { notes: "Sitzung 4." } })) as CharacterView;

  expect(asStored(updated)).toEqual([2, [], "Sitzung 4."]);
  expect(asStored(storedRecord())).toEqual([2, [], "Sitzung 4."]);
});

test("a change the server writes itself, the advancement mark of a dragon, stores a version 1 character as the current version", async () => {
  const { call, storedRecord } = await setup(() => 1);

  const check = (await call("roll", ALICE, { kind: "skill", skillIndex: 0 })) as CheckResult;

  expect(check.outcome).toBe("dragon");
  expect([storedRecord().schemaVersion, storedRecord().abilities, storedRecord().skills[0]!.advancement]).toEqual([2, [], true]);
});

test("joining voice with a version 1 active character pushes its public state", async () => {
  const { events, pushes } = await setup();
  await events.get("user:joined_voice")!({ userId: ALICE, channelId: VOICE });
  const names = pushes.flatMap(({ data }) => (data.type === "voiceState" ? [data.state?.name ?? null] : []));
  expect(names).toEqual(["Ylva Grünwald"]);
});

test("a stored record of the current version without abilities is invalid", () => {
  expect(rejection(() => readStoredCharacter({ ...JSON.parse(V1_TEXT), schemaVersion: CHARACTER_SCHEMA_VERSION }, ID))).toBe(INVALID);
});

test("a line break in an ability's name or WP cost is refused", () => {
  const ability = { name: "Keen nose", kind: "innate", wpCost: "" };
  const refusal = (part: object) => rejection(() => applyPatch(newCharacter(ID, ALICE), { name: "Ylva", abilities: [{ ...ability, ...part }] }));
  expect([refusal({ name: "a\nb" }), refusal({ wpCost: "1\n2" })]).toEqual([
    "abilities[0].name: Contains characters that are not allowed.",
    "abilities[0].wpCost: Contains characters that are not allowed.",
  ]);
});
