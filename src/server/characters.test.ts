import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import {
  CHARACTER_SCHEMA_VERSION,
  OWNER_ROLE_ID,
  PARTY_GM_ONLY,
  isCharChanged,
  type Character,
  type CharacterPatch,
  type CharacterView,
  type VoiceStateEntry,
} from "../contract";
import { errorField } from "../client/character-list";
import { sampleCharacter } from "../client/sample-character";
import { applyPatch, newCharacter } from "./character-schema";
import { registerCharacters } from "./characters";
import { fakeContext, type FakeOptions, type SentPush } from "./fake-context";
import { createWriteQueue } from "./write-queue";

const GM_ROLE = 5;
const PLAYER_ROLE = 2;
const OWNER = 1;
const ALICE = 7;
const BOB = 8;
const GM = 9;
// Ids that start with the game master's digits, to catch a prefix without its separator.
const NEIGHBOUR = 99;
const BIG_ID = 9_999_999_999;
const VOICE = 20;
const USERS = [
  { id: OWNER, roleIds: [OWNER_ROLE_ID] },
  { id: ALICE, roleIds: [PLAYER_ROLE] },
  { id: BOB, roleIds: [PLAYER_ROLE] },
  { id: GM, roleIds: [PLAYER_ROLE, GM_ROLE] },
  { id: NEIGHBOUR, roleIds: [PLAYER_ROLE] },
  { id: BIG_ID, roleIds: [PLAYER_ROLE] },
];
const MISSING_ID = `${ALICE}:00000000-0000-4000-8000-000000000000`;
const NOT_FOUND = "No such character. Reload the list.";
const NOT_IN_VOICE = "You are not connected to this voice channel.";
const UNKNOWN_USER = "Your account was not found. Sign in again.";
// No user of the host has this id.
const UNKNOWN = 4242;
const LIMIT = "You already have 10 characters. Delete one first.";
const GM_ONLY = "Only the game master can see the whole party.";
const NEWER = "This character was saved by a newer plugin version. Update the plugin.";

async function setup(options: Partial<FakeOptions> = {}) {
  const fake = fakeContext({ users: USERS, gmRole: GM_ROLE, voice: new Map([[VOICE, [ALICE, BOB]]]), ...options });
  const { changeCharacter } = await registerCharacters(fake.ctx, createWriteQueue());
  const call = (name: string, userId: number, payload?: unknown, invoker: Partial<TInvokerContext> = {}) =>
    fake.actions.get(name)!({ userId, source: "api", locale: "en", ...invoker }, payload);
  const create = async (userId: number, name: string) => (await call("char.create", userId, { name })) as CharacterView;
  const listMine = async (userId: number) => (await call("char.listMine", userId)) as CharacterView[];
  const storedCharacter = (id: string) => JSON.parse(fake.stored.get(`char:${id}`) ?? "null") as Character | null;
  return { ...fake, call, create, listMine, storedCharacter, changeCharacter };
}

async function rejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected a rejection");
}

test("a player can neither read, change nor delete another player's character, and learns nothing about it", async () => {
  const { call, create, storedCharacter, listMine } = await setup();
  const alices = await create(ALICE, "Ylva");
  const before = storedCharacter(alices.id);
  const missing = await rejection(call("char.get", BOB, { characterId: MISSING_ID }));
  expect(missing).toBe(NOT_FOUND);

  expect(await rejection(call("char.get", BOB, { characterId: alices.id }))).toBe(missing);
  expect(await rejection(call("char.update", BOB, { characterId: alices.id, patch: { name: "Mine" } }))).toBe(missing);
  expect(await rejection(call("char.delete", BOB, { characterId: alices.id }))).toBe(missing);
  expect(storedCharacter(alices.id)).toEqual(before);
  expect(await listMine(BOB)).toEqual([]);
});

test("a holder of the gmRole reads and changes every character", async () => {
  const { call, create, storedCharacter } = await setup();
  const alices = await create(ALICE, "Ylva");

  const read = (await call("char.get", GM, { characterId: alices.id })) as CharacterView;
  await call("char.update", GM, { characterId: alices.id, patch: { hp: { current: 4 } } });
  const party = (await call("char.listParty", GM, { voiceOnly: false })) as CharacterView[];

  expect(read.name).toBe("Ylva");
  expect(storedCharacter(alices.id)?.hp).toEqual({ current: 4, max: 10 });
  expect(party.map((character) => character.id)).toEqual([alices.id]);
});

test("with gmRole unset (0) only the server owner is game master", async () => {
  const { call, create, settings } = await setup();
  const alices = await create(ALICE, "Ylva");
  settings.gmRole = 0;

  expect(await rejection(call("char.get", GM, { characterId: alices.id }))).toBe(NOT_FOUND);
  expect(await rejection(call("char.listParty", GM, { voiceOnly: false }))).toBe(PARTY_GM_ONLY);
  expect(((await call("char.get", OWNER, { characterId: alices.id })) as CharacterView).name).toBe("Ylva");
  expect(await call("char.listParty", OWNER, { voiceOnly: false })).toHaveLength(1);
});

test("an invalid update is rejected, the stored character stays unchanged and nothing is pushed", async () => {
  const { call, create, storedCharacter, pushes } = await setup();
  const alices = await create(ALICE, "Ylva");
  const before = storedCharacter(alices.id);
  pushes.length = 0;

  const message = await rejection(call("char.update", ALICE, { characterId: alices.id, patch: { hp: { max: 0 } } }));

  expect(message).toStartWith("hp.max: ");
  expect(storedCharacter(alices.id)).toEqual(before);
  expect(pushes).toEqual([]);
});

test("an invalid create stores nothing", async () => {
  const { call, stored } = await setup();

  expect(await rejection(call("char.create", ALICE, { name: "" }))).toStartWith("name: ");
  expect(await rejection(call("char.create", ALICE, null))).toStartWith("patch: ");
  expect(stored.size).toBe(0);
});

test("rejections without a field are whole sentences without a prefix", async () => {
  const { call, create } = await setup();
  for (let index = 0; index < 10; index++) await create(ALICE, `Hero ${index}`);

  const rejections = {
    [NOT_FOUND]: [
      await rejection(call("char.get", ALICE, { characterId: "not-an-id" })),
      await rejection(call("char.get", ALICE, { characterId: MISSING_ID })),
      await rejection(call("char.update", ALICE, { characterId: MISSING_ID, patch: {} })),
      await rejection(call("char.delete", ALICE, { characterId: MISSING_ID })),
      await rejection(call("char.setActive", ALICE, { characterId: MISSING_ID })),
    ],
    [GM_ONLY]: [await rejection(call("char.listParty", ALICE, { voiceOnly: false }))],
    [UNKNOWN_USER]: [await rejection(call("char.listMine", 404))],
    [NOT_IN_VOICE]: [await rejection(call("char.voiceState", ALICE, { channelId: 21 }, { currentVoiceChannelId: VOICE }))],
    [LIMIT]: [await rejection(call("char.create", ALICE, { name: "Eleventh" }))],
  };

  for (const [wording, messages] of Object.entries(rejections)) {
    for (const message of messages) {
      expect(message).toBe(wording);
      expect(/^[A-Z].*\.$/.test(message)).toBe(true);
      expect(/^\w+: /.test(message)).toBe(false);
    }
  }
});

test("malformed action payloads are rejected with the payload field's name", async () => {
  const { call, create } = await setup();
  const alices = await create(ALICE, "Ylva");

  expect(await rejection(call("char.listParty", GM, { voiceOnly: "yes" }))).toBe("voiceOnly: Must be true or false.");
  expect(await rejection(call("char.voiceState", ALICE, { channelId: "20" }, { currentVoiceChannelId: VOICE }))).toBe("channelId: Must be a whole number.");
  expect(await rejection(call("char.update", ALICE, { characterId: alices.id }))).toStartWith("patch: ");
});

test("voiceState returns only the public values of the active characters of users in the caller's channel", async () => {
  const { call, create, voice } = await setup();
  voice.set(VOICE, [ALICE, BOB, OWNER]);
  const alices = await create(ALICE, "Ylva");
  await call("char.update", ALICE, { characterId: alices.id, patch: { conditions: { dazed: true }, notes: "secret" } });
  const bobs = await create(BOB, "Brann");
  await create(GM, "Not at the table");

  const states = (await call("char.voiceState", ALICE, { channelId: VOICE }, { currentVoiceChannelId: VOICE })) as VoiceStateEntry[];

  expect(states).toEqual([
    { userId: ALICE, state: { characterId: alices.id, name: "Ylva", hp: { current: 10, max: 10 }, wp: { current: 10, max: 10 }, conditions: ["dazed"] } },
    { userId: BOB, state: { characterId: bobs.id, name: "Brann", hp: { current: 10, max: 10 }, wp: { current: 10, max: 10 }, conditions: [] } },
  ]);
});

test("voiceState for a channel the caller is not connected to is rejected", async () => {
  const { call } = await setup();

  expect(await rejection(call("char.voiceState", GM, { channelId: VOICE }))).toBe(NOT_IN_VOICE);
  expect(await rejection(call("char.voiceState", GM, { channelId: VOICE }, { currentVoiceChannelId: 21 }))).toBe(NOT_IN_VOICE);
});

// The host leaves currentVoiceChannelId as it was when it takes someone out of voice.
test("voiceState is rejected once the server took the caller out of the channel", async () => {
  const { call, voice } = await setup();
  const ask = () => call("char.voiceState", ALICE, { channelId: VOICE }, { currentVoiceChannelId: VOICE });
  expect(await ask()).toEqual([]);

  voice.set(VOICE, [BOB]);

  expect(await rejection(ask())).toBe(NOT_IN_VOICE);
});

test("without a voice runtime nobody is connected: voiceState is rejected and listParty with voiceOnly is empty", async () => {
  const { call, create } = await setup({ voice: new Map() });
  await create(ALICE, "Ylva");
  const inVoice = { currentVoiceChannelId: VOICE };

  expect(await rejection(call("char.voiceState", ALICE, { channelId: VOICE }, inVoice))).toBe(NOT_IN_VOICE);
  expect(await call("char.listParty", GM, { voiceOnly: true }, inVoice)).toEqual([]);
});

test("listParty with voiceOnly lists the active character of each user in the game master's voice channel", async () => {
  const { call, create, voice } = await setup();
  voice.set(VOICE, [ALICE, BOB, GM]);
  const alices = await create(ALICE, "Ylva");
  await create(ALICE, "Second");
  const bobs = await create(BOB, "Brann");
  await create(OWNER, "Not at the table");

  const party = (await call("char.listParty", GM, { voiceOnly: true }, { currentVoiceChannelId: VOICE })) as CharacterView[];

  expect(party.map(({ id, active }) => ({ id, active }))).toEqual([
    { id: alices.id, active: true },
    { id: bobs.id, active: true },
  ]);
});

test("setActive accepts only the caller's own characters, a game master's call included", async () => {
  const { call, create, stored } = await setup();
  const alices = await create(ALICE, "Ylva");

  expect(await rejection(call("char.setActive", BOB, { characterId: alices.id }))).toBe(NOT_FOUND);
  expect(await rejection(call("char.setActive", GM, { characterId: alices.id }))).toBe(NOT_FOUND);
  expect(stored.has(`active:${BOB}`)).toBe(false);
  expect(stored.has(`active:${GM}`)).toBe(false);
});

test("the first character becomes active and listMine marks exactly one character active", async () => {
  const { call, create, listMine } = await setup();
  const first = await create(ALICE, "Ylva");
  const second = await create(ALICE, "Second");
  const activeIds = async () => (await listMine(ALICE)).filter((c) => c.active).map((c) => c.id);

  expect(first.active).toBe(true);
  expect(second.active).toBe(false);
  expect(await activeIds()).toEqual([first.id]);
  await call("char.setActive", ALICE, { characterId: second.id });
  expect(await activeIds()).toEqual([second.id]);
  await call("char.setActive", ALICE, { characterId: null });
  expect(await activeIds()).toEqual([]);
});

test("a game master deleting the active character clears the owner's pointer and activates no other", async () => {
  const { call, create, listMine, stored } = await setup();
  const gms = await create(GM, "Game master's own");
  const active = await create(ALICE, "Ylva");
  const other = await create(ALICE, "Second");

  await call("char.delete", GM, { characterId: active.id });

  expect(stored.has(`active:${ALICE}`)).toBe(false);
  expect(await listMine(ALICE)).toEqual([{ ...other, active: false }]);
  expect(stored.get(`active:${GM}`)).toBe(JSON.stringify(gms.id));
});

test("two concurrent updates of different fields of one character both persist", async () => {
  const { call, create, storedCharacter } = await setup({ slowStorage: true });
  const alices = await create(ALICE, "Ylva");

  await Promise.all([
    call("char.update", ALICE, { characterId: alices.id, patch: { notes: "from Alice" } }),
    call("char.update", GM, { characterId: alices.id, patch: { kin: "Human" } }),
    call("char.update", ALICE, { characterId: alices.id, patch: { hp: { current: 3 } } }),
    call("char.update", GM, { characterId: alices.id, patch: { wp: { current: 2 } } }),
  ]);

  const saved = storedCharacter(alices.id)!;
  expect([saved.notes, saved.kin, saved.hp.current, saved.wp.current]).toEqual(["from Alice", "Human", 3, 2]);
});

const ROPE = { name: "Rope", quantity: 1 };
const TORCH = { name: "Torch", quantity: 3 };

/** Alice's character with a filled inventory; `pushes` holds only what comes after it. */
async function setupInventory(options: Partial<FakeOptions> = {}) {
  const test = await setup(options);
  const { id } = await test.create(ALICE, "Ylva");
  await test.call("char.update", ALICE, { characterId: id, patch: { gear: [ROPE], notes: "Owes 3", coins: { gold: 1, silver: 2 } } });
  test.pushes.length = 0;
  const update = (userId: number, patch: CharacterPatch, expected?: unknown) => test.call("char.update", userId, { characterId: id, patch, expected });
  return { ...test, id, update };
}

test("an update whose expected values match, whatever the order of an entry's keys, is saved and pushed like one without them", async () => {
  const expecting = await setupInventory();
  const plain = await setupInventory();
  const patch = { gear: [ROPE, TORCH], coins: { gold: 5 } };

  await expecting.update(ALICE, patch, { gear: [{ quantity: 1, name: "Rope" }], notes: "Owes 3", coins: { silver: 2, gold: 1 } });
  await plain.update(ALICE, patch);

  expect(expecting.storedCharacter(expecting.id)).toMatchObject({ gear: [ROPE, TORCH], coins: { gold: 5, silver: 2, copper: 0 }, notes: "Owes 3" });
  expect(expecting.pushes.map(({ to, data }) => [to, data.type])).toEqual([
    ["users", "character"],
    ["voice", "voiceState"],
  ]);
  expect(expecting.pushes.map(({ to, data }) => [to, data.type])).toEqual(plain.pushes.map(({ to, data }) => [to, data.type]));
});

test.each([
  ["a list with one entry more", { gear: [ROPE, TORCH] }],
  ["a list with one entry less", { gear: [] }],
  ["another quantity", { gear: [{ ...ROPE, quantity: 2 }] }],
  ["one character in the notes", { notes: "Owes 4" }],
  ["a named coin", { coins: { silver: 3 } }],
  ["one of several fields", { notes: "Owes 3", gear: [] }],
])("an update that expects %s is refused as changed, and nothing is saved or pushed", async (_case, expected) => {
  const { id, update, stored, pushes } = await setupInventory();
  const before = stored.get(`char:${id}`);

  const message = await rejection(update(ALICE, { gear: [TORCH] }, expected));

  expect([message.split(":")[0], isCharChanged(message)]).toEqual(["CHAR_CHANGED", true]);
  expect(stored.get(`char:${id}`)).toBe(before);
  expect(pushes).toEqual([]);
});

test("a coin that changed but is not named in the expected values does not stand in the way", async () => {
  const { id, update, storedCharacter } = await setupInventory();
  await update(GM, { coins: { silver: 9 } });

  await update(ALICE, { coins: { gold: 2 } }, { coins: { gold: 1 } });

  expect(storedCharacter(id)?.coins).toEqual({ gold: 2, silver: 9, copper: 0 });
});

test("expected values that are no object are refused by their field and save nothing", async () => {
  const { id, update, storedCharacter } = await setupInventory();

  for (const expected of [null, "gear", [ROPE]]) {
    expect(await rejection(update(ALICE, { gear: [] }, expected))).toStartWith("expected: ");
  }
  expect(storedCharacter(id)?.gear).toEqual([ROPE]);
});

test("of two simultaneous updates that expect the same gear exactly one is saved, the other is refused as changed", async () => {
  const { id, update, storedCharacter } = await setupInventory({ slowStorage: true });
  const expected = { gear: [ROPE] };
  const lists = [[ROPE, TORCH], []];

  const results = await Promise.allSettled([update(ALICE, { gear: lists[0] }, expected), update(GM, { gear: lists[1] }, expected)]);

  const refused = results.flatMap((result) => (result.status === "rejected" ? [(result.reason as Error).message] : []));
  expect(refused.map(isCharChanged)).toEqual([true]);
  expect(storedCharacter(id)?.gear).toEqual(lists[results.findIndex(({ status }) => status === "fulfilled")]!);
});

test("another player's update is refused as not found, whether the expected values match or not", async () => {
  const { update } = await setupInventory();

  for (const expected of [{ gear: [ROPE] }, { gear: [] }, null]) {
    expect(await rejection(update(BOB, { gear: [] }, expected))).toBe(NOT_FOUND);
  }
});

test("a changed character is refused in the caller's language, and the client's check knows both texts", async () => {
  const { update, userData } = await setupInventory();
  const english = await rejection(update(ALICE, {}, { notes: "" }));
  userData.set(ALICE, { language: "de" });
  const german = await rejection(update(ALICE, {}, { notes: "" }));

  expect([english, german]).toEqual([
    "CHAR_CHANGED: The character has changed in the meantime, so nothing was saved. Check the current values and try again.",
    "CHAR_CHANGED: Der Charakter wurde inzwischen geändert, darum wurde nichts gespeichert. Prüfe den aktuellen Stand und versuche es noch einmal.",
  ]);
  expect([english, german, `${english} More.`, "CHAR_CHANGED: ", NOT_FOUND, undefined].map(isCharChanged)).toEqual([true, true, false, false, false, false]);
});

const SNEAKING = { name: "Sneaking", attribute: "AGL", value: 14, trained: true, advancement: false } as const;
const markFirstSkill = ({ skills }: Character): CharacterPatch => ({ skills: skills.with(0, { ...skills[0]!, advancement: true }) });

test("a change the server makes waits in the owner's queue, so a concurrent update of another field and the change both persist", async () => {
  const { call, create, storedCharacter, changeCharacter } = await setup({ slowStorage: true });
  const alices = await create(ALICE, "Ylva");
  await call("char.update", ALICE, { characterId: alices.id, patch: { skills: [SNEAKING] } });

  await Promise.all([
    changeCharacter(alices.id, markFirstSkill),
    call("char.update", ALICE, { characterId: alices.id, patch: { notes: "Owes the ferryman." } }),
  ]);

  const saved = storedCharacter(alices.id)!;
  expect([saved.skills[0]!.advancement, saved.notes]).toEqual([true, "Owes the ferryman."]);
});

test("a change the server makes is saved and pushed like an update, and resolves to the saved record", async () => {
  const { call, create, storedCharacter, changeCharacter, pushes } = await setup();
  const alices = await create(ALICE, "Ylva");
  await call("char.update", ALICE, { characterId: alices.id, patch: { skills: [SNEAKING] } });
  pushes.length = 0;

  const saved = await changeCharacter(alices.id, markFirstSkill);

  expect([saved, saved?.skills]).toEqual([storedCharacter(alices.id)!, [{ ...SNEAKING, advancement: true }]]);
  expect(pushes.map(({ to, data }) => [to, data.type])).toEqual([
    ["users", "character"],
    ["voice", "voiceState"],
  ]);
  expect(pushes[0]).toMatchObject({ data: { character: saved, active: true } });
  expect(pushes[0]!.to === "users" && [...pushes[0]!.userIds].sort()).toEqual([OWNER, ALICE, GM]);
});

test("a change that fails the validation, or throws, saves and pushes nothing and rejects with its sentence", async () => {
  const { create, storedCharacter, changeCharacter, pushes } = await setup();
  const alices = await create(ALICE, "Ylva");
  const before = storedCharacter(alices.id);
  pushes.length = 0;

  expect(await rejection(changeCharacter(alices.id, () => ({ hp: { current: 99 } })))).toBe("hp.current: Must be a whole number from 0 to 30.");
  const thrown = rejection(
    changeCharacter(alices.id, () => {
      throw new Error("ROLL_PUSH_TAKEN: Taken.");
    }),
  );
  expect(await thrown).toBe("ROLL_PUSH_TAKEN: Taken.");
  expect([storedCharacter(alices.id), pushes]).toEqual([before, []]);
});

test("a change of a missing character, or one that changes nothing, resolves to undefined and saves and pushes nothing", async () => {
  const { create, stored, changeCharacter, pushes } = await setup();
  const alices = await create(ALICE, "Ylva");
  const before = new Map(stored);
  pushes.length = 0;
  const seen: string[] = [];

  const results = [
    await changeCharacter(MISSING_ID, (character) => (seen.push(character.id), markFirstSkill(character))),
    await changeCharacter(alices.id, (character) => (seen.push(character.id), undefined)),
  ];

  expect([results, seen, pushes, new Map(stored)]).toEqual([[undefined, undefined], [alices.id], [], before]);
});

test("listParty returns every character beyond one storage page", async () => {
  const { call, stored } = await setup();
  const count = 1005;
  for (let index = 0; index < count; index++) {
    const owner = 100 + Math.floor(index / 10);
    const id = `${owner}:${crypto.randomUUID()}`;
    stored.set(`char:${id}`, JSON.stringify({ ...newCharacter(id, owner), name: `Hero ${index}` }));
    if (index % 10 === 0) stored.set(`active:${owner}`, JSON.stringify(id));
  }

  const party = (await call("char.listParty", GM, { voiceOnly: false })) as CharacterView[];

  expect(party).toHaveLength(count);
  expect(new Set(party.map((character) => character.id)).size).toBe(count);
  expect(party.filter((character) => character.active)).toHaveLength(Math.ceil(count / 10));
});

function worstCaseCharacter(id: string, owner: number): Character {
  const text = (length: number) => "€".repeat(length);
  return applyPatch(newCharacter(id, owner), {
    name: text(60),
    kin: text(40),
    profession: text(40),
    age: text(20),
    weakness: text(200),
    memento: text(200),
    notes: text(4000),
    attributes: { STR: 18, CON: 18, AGL: 18, INT: 18, WIL: 18, CHA: 18 },
    hp: { current: 30, max: 30 },
    wp: { current: 30, max: 30 },
    movement: 30,
    skills: Array.from({ length: 60 }, () => ({ name: text(40), attribute: "STR", value: 20, trained: false, advancement: false })),
    abilities: Array.from({ length: 20 }, () => ({ name: text(40), kind: "innate", wpCost: text(20) })),
    weapons: Array.from({ length: 10 }, () => ({ name: text(40), grip: "2h", range: text(20), damage: text(20), durability: 99, features: text(200) })),
    armor: { name: text(40), rating: 20 },
    helmet: { name: text(40), rating: 20 },
    gear: Array.from({ length: 50 }, () => ({ name: text(60), quantity: 999 })),
    coins: { gold: 99_999, silver: 99_999, copper: 99_999 },
  });
}

test("a fully filled character stays below 64 KB as a stored record and as a push", async () => {
  const { call, create, pushes, stored } = await setup();
  const big = await create(BIG_ID, "Big");
  await call("char.setActive", BIG_ID, { characterId: null });
  const { schemaVersion: _, id: __, ownerUserId: ___, ...patch } = worstCaseCharacter(big.id, BIG_ID);
  pushes.length = 0;

  await call("char.update", BIG_ID, { characterId: big.id, patch });

  const [push] = pushes;
  expect(push?.data.type).toBe("character");
  // The data model's worst case: 45 886 and 45 934 bytes before the abilities, which add 15 for
  // `,"abilities":[]` and 20 entries of 219 bytes (`{"name":"` 9, 40 × 3, `","kind":"innate","wpCost":"` 28,
  // 20 × 3, `"}` 2) with 19 commas between them: 4 414 bytes more each. The death rolls add 42 for
  // `"deathRolls":{"successes":0,"failures":0},`, the same with any count of one digit.
  const record = Buffer.byteLength(stored.get(`char:${big.id}`)!);
  const fullPush = Buffer.byteLength(JSON.stringify(push!.data));
  expect([record, fullPush]).toEqual([50_342, 50_390]);
  expect(Math.max(record, fullPush)).toBeLessThan(65_536);
});

test("an update pushes the full record only to the owner and the game masters, the voice channel gets public values", async () => {
  const { call, create, pushes } = await setup();
  const alices = await create(ALICE, "Ylva");
  pushes.length = 0;

  await call("char.update", GM, { characterId: alices.id, patch: { notes: "secret", conditions: { scared: true } } });

  expect(pushes).toHaveLength(2);
  const [toUsers, toVoice] = pushes;
  expect(toUsers).toMatchObject({ to: "users", data: { type: "character", active: true, character: { notes: "secret" } } });
  expect(toUsers!.to === "users" && [...toUsers!.userIds].sort()).toEqual([OWNER, ALICE, GM]);
  expect(toVoice).toEqual({
    to: "voice",
    channelId: VOICE,
    data: {
      type: "voiceState",
      userId: ALICE,
      state: { characterId: alices.id, name: "Ylva", hp: { current: 10, max: 10 }, wp: { current: 10, max: 10 }, conditions: ["scared"] },
    },
  });
});

const ABILITIES = [
  { name: "Keen nose", kind: "innate", wpCost: "" },
  { name: "Iron will", kind: "heroic", wpCost: "3" },
] as const;
const PUBLIC_FIELDS = ["characterId", "name", "hp", "wp", "conditions"];

test("a game master's change of the abilities goes in the full record to the owner and the game masters, never to the voice channel", async () => {
  const { call, create, pushes } = await setup();
  const alices = await create(ALICE, "Ylva");
  pushes.length = 0;

  await call("char.update", GM, { characterId: alices.id, patch: { abilities: ABILITIES } });
  const states = (await call("char.voiceState", ALICE, { channelId: VOICE }, { currentVoiceChannelId: VOICE })) as VoiceStateEntry[];

  const [toUsers, toVoice] = pushes;
  expect(toUsers!.to === "users" && [...toUsers!.userIds].sort()).toEqual([OWNER, ALICE, GM]);
  expect(toUsers!.data.type === "character" && toUsers!.data.character.abilities).toEqual([...ABILITIES]);
  expect([toVoice!.to, toVoice!.data.type === "voiceState" && Object.keys(toVoice!.data.state!)]).toEqual(["voice", PUBLIC_FIELDS]);
  expect(states.map(({ state }) => Object.keys(state))).toEqual([PUBLIC_FIELDS]);
});

test("death rolls go in the full record to the owner and the game masters, never to the voice channel", async () => {
  const { call, create, pushes } = await setup();
  const alices = await create(ALICE, "Ylva");
  pushes.length = 0;

  await call("char.update", ALICE, { characterId: alices.id, patch: { hp: { current: 0 }, deathRolls: { failures: 2 } } });
  const states = (await call("char.voiceState", ALICE, { channelId: VOICE }, { currentVoiceChannelId: VOICE })) as VoiceStateEntry[];

  const [toUsers, toVoice] = pushes;
  expect(toUsers!.to === "users" && [...toUsers!.userIds].sort()).toEqual([OWNER, ALICE, GM]);
  expect(toUsers!.data.type === "character" && toUsers!.data.character.deathRolls).toEqual({ successes: 0, failures: 2 });
  expect([toVoice!.to, toVoice!.data.type === "voiceState" && Object.keys(toVoice!.data.state!)]).toEqual(["voice", PUBLIC_FIELDS]);
  expect(states.map(({ state }) => Object.keys(state))).toEqual([PUBLIC_FIELDS]);
});

test("a game master's healing stores a dying character without death rolls, and a condition the server sets keeps them", async () => {
  const { call, create, storedCharacter, changeCharacter } = await setup();
  const alices = await create(ALICE, "Ylva");
  expect(alices.deathRolls).toEqual({ successes: 0, failures: 0 });
  await call("char.update", ALICE, { characterId: alices.id, patch: { hp: { current: 0 } } });
  await call("char.update", ALICE, { characterId: alices.id, patch: { deathRolls: { successes: 2 } } });

  await changeCharacter(alices.id, () => ({ conditions: { dazed: true } }));
  const afterCondition = storedCharacter(alices.id)?.deathRolls;
  await call("char.update", GM, { characterId: alices.id, patch: { hp: { current: 1 } } });

  expect([afterCondition, storedCharacter(alices.id)?.deathRolls]).toEqual([
    { successes: 2, failures: 0 },
    { successes: 0, failures: 0 },
  ]);
});

test("another player cannot change a character's abilities and learns nothing about it", async () => {
  const { call, create, storedCharacter, pushes } = await setup();
  const alices = await create(ALICE, "Ylva");
  pushes.length = 0;

  expect(await rejection(call("char.update", BOB, { characterId: alices.id, patch: { abilities: ABILITIES } }))).toBe(NOT_FOUND);
  expect([storedCharacter(alices.id)?.abilities, pushes.length]).toEqual([[], 0]);
});

test("a new character is stored with no abilities", async () => {
  const { create, storedCharacter } = await setup();
  const alices = await create(ALICE, "Ylva");

  expect([alices.abilities, storedCharacter(alices.id)?.abilities]).toEqual([[], []]);
});

// What an older plugin does with a record a newer one saved, shown with a record one version ahead.
test("a character saved by a newer plugin counts as no active character and is left out of every list, and stays stored", async () => {
  const { call, create, stored, listMine, errors } = await setup();
  const alices = await create(ALICE, "Ylva");
  const key = `char:${alices.id}`;
  const newer = JSON.stringify({ ...JSON.parse(stored.get(key)!), schemaVersion: CHARACTER_SCHEMA_VERSION + 1 });
  stored.set(key, newer);
  const inVoice = { currentVoiceChannelId: VOICE };

  const states = await call("char.voiceState", ALICE, { channelId: VOICE }, inVoice);
  const atTable = await call("char.listParty", GM, { voiceOnly: true }, inVoice);
  const party = await call("char.listParty", GM, { voiceOnly: false });

  expect([states, atTable, party, await listMine(ALICE)]).toEqual([[], [], [], []]);
  expect(await rejection(call("char.get", ALICE, { characterId: alices.id }))).toBe(NEWER);
  expect(errors).toEqual([`Skipped character ${key}: ${NEWER}`, `Skipped character ${key}: ${NEWER}`]);
  expect([stored.get(key) === newer, stored.get(`active:${ALICE}`)]).toEqual([true, JSON.stringify(alices.id)]);
});

test("deleting the active character pushes the deletion, a cleared pointer and an empty voice state", async () => {
  const { call, create, pushes } = await setup();
  const alices = await create(ALICE, "Ylva");
  pushes.length = 0;

  await call("char.delete", ALICE, { characterId: alices.id });

  expect(pushes.map(({ to, data }) => ({ to, data }))).toEqual([
    { to: "users", data: { type: "characterDeleted", characterId: alices.id } },
    { to: "users", data: { type: "activeCharacter", userId: ALICE, characterId: null } },
    { to: "voice", data: { type: "voiceState", userId: ALICE, state: null } },
  ]);
});

test("setActive pushes the pointer to the owner and the game masters and the public state to the voice channel", async () => {
  const { call, create, pushes } = await setup();
  await create(ALICE, "Ylva");
  const second = await create(ALICE, "Second");
  pushes.length = 0;

  await call("char.setActive", ALICE, { characterId: second.id });

  const [pointer, state] = pushes;
  expect(pointer).toEqual({ to: "users", userIds: [ALICE, OWNER, GM], data: { type: "activeCharacter", userId: ALICE, characterId: second.id } });
  expect(state).toMatchObject({ to: "voice", channelId: VOICE, data: { type: "voiceState", userId: ALICE, state: { characterId: second.id } } });
});

test("joining a voice channel pushes the joiner's public state to that channel", async () => {
  const { create, events, pushes } = await setup();
  const alices = await create(ALICE, "Ylva");
  pushes.length = 0;

  await events.get("user:joined_voice")!({ userId: ALICE, channelId: 30 });

  expect(pushes).toMatchObject([{ to: "voice", channelId: 30, data: { type: "voiceState", userId: ALICE, state: { characterId: alices.id } } }]);
});

const OTHER_VOICE = 21;
const DELETED_VOICE = 404;
const voicePushes = (pushes: SentPush[]) => pushes.flatMap((push) => (push.to === "voice" ? [{ channelId: push.channelId, data: push.data }] : []));

/** ALICE plays in VOICE and BOB in OTHER_VOICE, each with an active character; the setting is as given. */
async function setupTwoChannels(valueChannels: number[]) {
  const game = await setup({ voice: new Map([[VOICE, [ALICE]], [OTHER_VOICE, [BOB]]]) });
  const alices = await game.create(ALICE, "Ylva");
  const bobs = await game.create(BOB, "Brann");
  game.settings.valueChannels = valueChannels;
  game.pushes.length = 0;
  const snapshot = (userId: number, channelId: number) =>
    game.call("char.voiceState", userId, { channelId }, { currentVoiceChannelId: channelId }) as Promise<VoiceStateEntry[]>;
  const save = async (channels: number[]) => {
    game.settings.valueChannels = channels;
    game.pushes.length = 0;
    await game.events.get("setting:set")!({ key: "valueChannels", value: channels });
  };
  return { ...game, alices, bobs, snapshot, save };
}

test.each([
  ["no channel chosen", [], true, true],
  ["one chosen", [VOICE], true, false],
  ["both chosen", [VOICE, OTHER_VOICE], true, true],
  ["a deleted one beside it", [DELETED_VOICE, VOICE], true, false],
  ["only a deleted one", [DELETED_VOICE], false, false],
])("with %s the snapshot holds values only where they may show", async (_case, chosen, inVoice, inOther) => {
  const { snapshot } = await setupTwoChannels(chosen);

  expect((await snapshot(ALICE, VOICE)).map(({ userId }) => userId)).toEqual(inVoice ? [ALICE] : []);
  expect((await snapshot(BOB, OTHER_VOICE)).map(({ userId }) => userId)).toEqual(inOther ? [BOB] : []);
});

test.each([
  ["no channel chosen", [], [VOICE, OTHER_VOICE]],
  ["one chosen", [VOICE], [VOICE]],
  ["both chosen", [VOICE, OTHER_VOICE], [VOICE, OTHER_VOICE]],
  ["a deleted one beside it", [DELETED_VOICE, VOICE], [VOICE]],
  ["only a deleted one", [DELETED_VOICE], []],
])("with %s a change, a choice, a join and a delete bring values only to the channels that may show them", async (_case, chosen, shown) => {
  const { call, alices, bobs, events, pushes } = await setupTwoChannels(chosen);
  const both = [
    { userId: ALICE, id: alices.id, channelId: VOICE },
    { userId: BOB, id: bobs.id, channelId: OTHER_VOICE },
  ];
  const steps: ((of: (typeof both)[number]) => unknown)[] = [
    ({ userId, id }) => call("char.update", userId, { characterId: id, patch: { hp: { current: 3 } } }),
    ({ userId }) => call("char.setActive", userId, { characterId: null }),
    ({ userId, id }) => call("char.setActive", userId, { characterId: id }),
    ({ userId, channelId }) => events.get("user:joined_voice")!({ userId, channelId }),
    ({ userId, id }) => call("char.delete", userId, { characterId: id }),
  ];

  for (const step of steps) {
    pushes.length = 0;
    for (const player of both) await step(player);
    const sent = voicePushes(pushes);
    expect(sent.map(({ channelId }) => channelId).filter((id) => shown.includes(id))).toEqual(shown);
    expect(sent.filter(({ channelId, data }) => !shown.includes(channelId) && (data as { state?: unknown }).state !== null)).toEqual([]);
  }
});

test("a changed choice of channels takes the values out of the channels left out and brings them back, at once", async () => {
  const { save, pushes, alices, bobs } = await setupTwoChannels([]);

  await save([VOICE]);
  expect(voicePushes(pushes)).toMatchObject([
    { channelId: VOICE, data: { type: "voiceState", userId: ALICE, state: { characterId: alices.id } } },
    { channelId: OTHER_VOICE, data: { type: "voiceState", userId: BOB, state: null } },
  ]);

  await save([]);
  expect(voicePushes(pushes)).toMatchObject([
    { channelId: VOICE, data: { userId: ALICE, state: { characterId: alices.id } } },
    { channelId: OTHER_VOICE, data: { userId: BOB, state: { characterId: bobs.id } } },
  ]);
});

test("a channel left out loses the values of everyone in it", async () => {
  const { create, settings, events, pushes } = await setup();
  await create(ALICE, "Ylva");
  await create(BOB, "Brann");
  pushes.length = 0;

  settings.valueChannels = [OTHER_VOICE];
  await events.get("setting:set")!({ key: "valueChannels", value: [OTHER_VOICE] });

  expect(voicePushes(pushes).map(({ data }) => data)).toEqual([
    { type: "voiceState", userId: ALICE, state: null },
    { type: "voiceState", userId: BOB, state: null },
  ]);
});

/** ALICE leaves VOICE, the setting is saved, she comes back; what BOB, who stayed, was told about her, step by step. */
async function awayWhileSaving(valueChannels: number[]) {
  const voice = new Map([[VOICE, [ALICE, BOB]], [OTHER_VOICE, [] as number[]]]);
  const { create, settings, events, pushes } = await setup({ voice });
  const { id } = await create(ALICE, "Ylva");
  const told = () => {
    const about = voicePushes(pushes).filter(({ channelId, data }) => channelId === VOICE && "userId" in data && data.userId === ALICE);
    pushes.length = 0;
    return about.map(({ data }) => data);
  };
  told();
  voice.set(VOICE, [BOB]);
  await events.get("user:left_voice")!({ userId: ALICE, channelId: VOICE });
  const onLeaving = told();
  settings.valueChannels = valueChannels;
  await events.get("setting:set")!({ key: "valueChannels", value: valueChannels });
  voice.set(VOICE, [BOB, ALICE]);
  await events.get("user:joined_voice")!({ userId: ALICE, channelId: VOICE });
  return { id, onLeaving, onReturn: told() };
}

test("who comes back to a channel left out meanwhile shows no values to those who stayed", async () => {
  const { onReturn } = await awayWhileSaving([OTHER_VOICE]);

  expect(onReturn).toEqual([{ type: "voiceState", userId: ALICE, state: null }]);
});

test("who leaves takes the values along, and brings them back to a channel that shows them", async () => {
  const { id, onLeaving, onReturn } = await awayWhileSaving([VOICE]);

  expect(onLeaving).toEqual([{ type: "voiceState", userId: ALICE, state: null }]);
  expect(onReturn).toMatchObject([{ type: "voiceState", userId: ALICE, state: { characterId: id } }]);
});

test.each([["its owner", ALICE], ["someone else", GM]])("a sheet saved while %s joins is not overwritten by the values read before it", async (_who, joiner) => {
  const { ctx, call, create, events, pushes } = await setup({ voice: new Map([[VOICE, [ALICE, GM]]]) });
  const alices = await create(ALICE, "Ylva");
  pushes.length = 0;
  const { get } = ctx.storage;
  let answerJoin = () => {};
  const held = new Promise<void>((resolve) => (answerJoin = resolve));
  // The join's read of the sheet gets its answer late; every later read goes through.
  ctx.storage.get = async <T>(key: string) => {
    const value = await get<T>(key);
    if (key === `char:${alices.id}`) {
      ctx.storage.get = get;
      await held;
    }
    return value;
  };

  const joining = events.get("user:joined_voice")!({ userId: joiner, channelId: VOICE });
  await Bun.sleep(1);
  const saving = call("char.update", ALICE, { characterId: alices.id, patch: { hp: { current: 2 } } });
  await Bun.sleep(5);
  answerJoin();
  await Promise.all([joining, saving]);

  const about = pushes.filter(({ data }) => data.type === "voiceState" && data.userId === ALICE);
  expect(about.at(-1)?.data).toMatchObject({ state: { hp: { current: 2 } } });
});

/** What the server told GM alone about the others, by user id: the last state of each, reduced to its name and HP. */
function toldJoiner(pushes: SentPush[]) {
  const told = pushes.flatMap((push) => (push.to === "users" && push.data.type === "voiceState" ? [{ userIds: push.userIds, ...push.data }] : []));
  expect(told.filter(({ userIds }) => userIds.join() !== String(GM))).toEqual([]);
  return Object.fromEntries(told.map(({ userId, state }) => [userId, state && `${state.name} ${state.hp.current}`]));
}

test("who joins is told the current values of everyone in the channel, and that the others who play are not there", async () => {
  const { call, create, voice, events, pushes } = await setup({ voice: new Map([[VOICE, [ALICE, BOB, OWNER]], [21, [NEIGHBOUR]]]) });
  const alices = await create(ALICE, "Ylva");
  await create(BOB, "Brann");
  await create(NEIGHBOUR, "Elsewhere");
  // While GM is away ALICE is hurt and BOB plays no character any more.
  await call("char.update", ALICE, { characterId: alices.id, patch: { hp: { current: 4 } } });
  await call("char.setActive", BOB, { characterId: null });
  voice.set(VOICE, [ALICE, BOB, OWNER, GM]);
  pushes.length = 0;

  await events.get("user:joined_voice")!({ userId: GM, channelId: VOICE });

  expect(toldJoiner(pushes)).toEqual({ [ALICE]: "Ylva 4", [BOB]: null, [OWNER]: null, [NEIGHBOUR]: null });
  expect(voicePushes(pushes)).toEqual([{ channelId: VOICE, data: { type: "voiceState", userId: GM, state: null } }]);
});

test("who joins a channel left out by the setting is told no values", async () => {
  const { create, voice, settings, events, pushes } = await setup();
  await create(ALICE, "Ylva");
  await create(BOB, "Brann");
  settings.valueChannels = [OTHER_VOICE];
  voice.set(VOICE, [ALICE, BOB, GM]);
  pushes.length = 0;

  await events.get("user:joined_voice")!({ userId: GM, channelId: VOICE });

  expect(toldJoiner(pushes)).toEqual({ [ALICE]: null, [BOB]: null });
});

test("who leaves while the values for a joiner are read is told to that joiner as gone", async () => {
  const { create, voice, events, pushes } = await setup({ slowStorage: true });
  await create(ALICE, "Ylva");
  voice.set(VOICE, [ALICE, GM]);
  pushes.length = 0;

  const joining = events.get("user:joined_voice")!({ userId: GM, channelId: VOICE });
  voice.set(VOICE, [GM]);
  await joining;

  expect(toldJoiner(pushes)).toEqual({ [ALICE]: null });
});

test("who left again while the values were read is told nothing", async () => {
  const { create, voice, events, pushes } = await setup({ slowStorage: true });
  await create(ALICE, "Ylva");
  voice.set(VOICE, [ALICE, GM]);
  pushes.length = 0;

  const joining = events.get("user:joined_voice")!({ userId: GM, channelId: VOICE });
  voice.set(VOICE, [ALICE]);
  await joining;

  expect(toldJoiner(pushes)).toEqual({});
});

test("another setting saved pushes nothing", async () => {
  const { events, pushes } = await setupTwoChannels([VOICE]);

  await events.get("setting:set")!({ key: "language", value: "de" });

  expect(pushes).toEqual([]);
});

test("a choice of channels saved while a snapshot is read counts for that snapshot", async () => {
  const { ctx, snapshot, settings } = await setupTwoChannels([]);
  const { get } = ctx.storage;
  ctx.storage.get = (key) => {
    settings.valueChannels = [VOICE];
    return get(key);
  };

  expect(await snapshot(BOB, OTHER_VOICE)).toEqual([]);
});

test("a sheet saved while the choice of channels changes is not overwritten by its older values", async () => {
  const game = await setup({ slowStorage: true });
  const alices = await game.create(ALICE, "Ylva");
  game.pushes.length = 0;

  await Promise.all([
    game.call("char.update", ALICE, { characterId: alices.id, patch: { hp: { current: 2 } } }),
    game.events.get("setting:set")!({ key: "valueChannels", value: [] }),
  ]);

  expect(voicePushes(game.pushes).at(-1)?.data).toMatchObject({ userId: ALICE, state: { hp: { current: 2 } } });
});

test("a failed push is logged and the saved change stays", async () => {
  const { ctx, call, create, errors, storedCharacter } = await setup();
  const alices = await create(ALICE, "Ylva");
  ctx.push.toUsers = () => {
    throw new Error("push refused");
  };

  const updated = (await call("char.update", ALICE, { characterId: alices.id, patch: { name: "Renamed" } })) as CharacterView;

  expect(updated.name).toBe("Renamed");
  expect(storedCharacter(alices.id)?.name).toBe("Renamed");
  expect(errors).toEqual(["Push failed, the change is saved: push refused"]);
});

test("a user's own list and character limit ignore users whose ids start with the same digits", async () => {
  const { create, listMine } = await setup();
  for (let index = 0; index < 10; index++) await create(NEIGHBOUR, `Neighbour ${index}`);
  await create(BIG_ID, "Big");
  expect(await listMine(GM)).toEqual([]);

  const own = await create(GM, "Own");

  expect((await listMine(GM)).map((character) => character.id)).toEqual([own.id]);
});

test("only a change to the active character reaches the voice channel", async () => {
  const { call, create, pushes } = await setup();
  const active = await create(ALICE, "Ylva");
  const inactive = await create(ALICE, "Second");
  const voicePushes = () => pushes.filter((push) => push.to === "voice");
  pushes.length = 0;

  await call("char.update", ALICE, { characterId: inactive.id, patch: { name: "Renamed" } });
  expect(voicePushes()).toEqual([]);
  await call("char.update", ALICE, { characterId: active.id, patch: { name: "Ylva Grünwald" } });

  expect(voicePushes()).toMatchObject([{ channelId: VOICE, data: { type: "voiceState", state: { characterId: active.id } } }]);
});

test("an update racing a delete of the same character does not bring it back", async () => {
  const { call, create, stored } = await setup({ slowStorage: true });
  const alices = await create(ALICE, "Ylva");

  const [deleted, updated] = await Promise.allSettled([
    call("char.delete", ALICE, { characterId: alices.id }),
    call("char.update", GM, { characterId: alices.id, patch: { notes: "too late" } }),
  ]);

  expect(deleted.status).toBe("fulfilled");
  expect(updated.status === "rejected" && (updated.reason as Error).message).toBe(NOT_FOUND);
  expect(stored.has(`char:${alices.id}`)).toBe(false);
});

test("choosing a character while it is being deleted keeps the previous active character", async () => {
  const { call, create, stored } = await setup({ slowStorage: true });
  const first = await create(ALICE, "Ylva");
  const second = await create(ALICE, "Second");

  const [deleted, chosen] = await Promise.allSettled([
    call("char.delete", ALICE, { characterId: second.id }),
    call("char.setActive", ALICE, { characterId: second.id }),
  ]);

  expect(deleted.status).toBe("fulfilled");
  expect(chosen.status === "rejected" && (chosen.reason as Error).message).toBe(NOT_FOUND);
  expect(stored.get(`active:${ALICE}`)).toBe(JSON.stringify(first.id));
});

// Leaving a channel pushes nothing, so the others may still hold the joiner's state from an earlier visit.
test("a user without an active character joining voice pushes that the joiner has no state", async () => {
  const { events, pushes, errors } = await setup();

  await events.get("user:joined_voice")!({ userId: BOB, channelId: 30 });

  expect(pushes).toEqual([{ to: "voice", channelId: 30, data: { type: "voiceState", userId: BOB, state: null } }]);
  expect(errors).toEqual([]);
});

test("deleting an own id without a stored character is rejected as not found and pushes nothing", async () => {
  const { call, pushes } = await setup();

  expect(await rejection(call("char.delete", ALICE, { characterId: MISSING_ID }))).toBe(NOT_FOUND);
  expect(pushes).toEqual([]);
});

test("malformed character ids are rejected as not found before they reach storage", async () => {
  const { call } = await setup();
  const tooLong = `${ALICE}:${"a".repeat(300)}`;

  for (const characterId of ["abc", `${ALICE}:x`, "", tooLong, [MISSING_ID]]) {
    expect(await rejection(call("char.get", ALICE, { characterId }))).toBe(NOT_FOUND);
    expect(await rejection(call("char.update", ALICE, { characterId, patch: {} }))).toBe(NOT_FOUND);
    expect(await rejection(call("char.delete", ALICE, { characterId }))).toBe(NOT_FOUND);
    expect(await rejection(call("char.setActive", ALICE, { characterId }))).toBe(NOT_FOUND);
  }
});

test("an active pointer that names another user's character or no id counts as no active character", async () => {
  const { call, create, stored } = await setup();
  const alices = await create(ALICE, "Ylva");
  await call("char.setActive", ALICE, { characterId: null });
  stored.set(`active:${BOB}`, JSON.stringify(alices.id));
  stored.set(`active:${OWNER}`, JSON.stringify(42));

  const party = (await call("char.listParty", GM, { voiceOnly: false })) as CharacterView[];
  const states = await call("char.voiceState", ALICE, { channelId: VOICE }, { currentVoiceChannelId: VOICE });

  expect(party.map(({ id, active }) => ({ id, active }))).toEqual([{ id: alices.id, active: false }]);
  expect(states).toEqual([]);
});

/** What stands before the first ": " as the client reads a field's path: a code, a path or nothing. */
const head = (text: string) => /^([\w.[\]]+): /.exec(text)?.[1] ?? "";

test("each character action refuses a German caller in German, with the same field path or none in front, and the English caller as before", async () => {
  const { call, create, stored, userData } = await setup();
  const alices = await create(ALICE, "Ylva");
  for (let count = 1; count < 10; count++) await create(ALICE, `Hero ${count}`);
  const broken = await create(BOB, "Brann");
  const newer = await create(BOB, "Ama");
  stored.set(`char:${broken.id}`, JSON.stringify({ ...broken, name: "" }));
  stored.set(`char:${newer.id}`, JSON.stringify({ ...newer, schemaVersion: CHARACTER_SCHEMA_VERSION + 1 }));
  const inVoice = { currentVoiceChannelId: VOICE };
  const refusals = async () => ({
    get: await rejection(call("char.get", ALICE, { characterId: MISSING_ID })),
    update: await rejection(call("char.update", ALICE, { characterId: alices.id, patch: { hp: { max: 40 } } })),
    delete: await rejection(call("char.delete", ALICE, { characterId: MISSING_ID })),
    setActive: await rejection(call("char.setActive", ALICE, { characterId: MISSING_ID })),
    create: await rejection(call("char.create", ALICE, { name: "One too many" })),
    listParty: await rejection(call("char.listParty", ALICE, { voiceOnly: false })),
    voiceOnly: await rejection(call("char.listParty", GM, { voiceOnly: "yes" })),
    channelId: await rejection(call("char.voiceState", ALICE, { channelId: "20" }, inVoice)),
    voiceState: await rejection(call("char.voiceState", ALICE, { channelId: 21 }, inVoice)),
    listMine: await rejection(call("char.listMine", UNKNOWN)),
    invalid: await rejection(call("char.get", BOB, { characterId: broken.id })),
    newer: await rejection(call("char.get", BOB, { characterId: newer.id })),
  });
  const english = await refusals();
  for (const userId of [ALICE, BOB, GM, UNKNOWN]) userData.set(userId, { language: "de" });

  const german = await refusals();

  expect(english).toEqual({
    get: NOT_FOUND,
    update: "hp.max: Must be a whole number from 1 to 30.",
    delete: NOT_FOUND,
    setActive: NOT_FOUND,
    create: LIMIT,
    listParty: GM_ONLY,
    voiceOnly: "voiceOnly: Must be true or false.",
    channelId: "channelId: Must be a whole number.",
    voiceState: NOT_IN_VOICE,
    listMine: UNKNOWN_USER,
    invalid: "This character's stored data is invalid. Ask the game master to delete it.",
    newer: NEWER,
  });
  for (const [action, text] of Object.entries(german)) {
    const englishText = english[action as keyof typeof english];
    const field = errorField(englishText, sampleCharacter());
    expect({ action, head: head(text), differs: text !== englishText, field: errorField(text, sampleCharacter()) }).toEqual({
      action,
      head: head(englishText),
      differs: true,
      field,
    });
  }
  expect([german.update, german.get, german.listParty]).toEqual([
    "hp.max: Muss eine ganze Zahl von 1 bis 30 sein.",
    "Diesen Charakter gibt es nicht. Lade die Liste neu.",
    "Nur die Spielleitung sieht die ganze Gruppe.",
  ]);
});

test("expected hit points are compared by subfield, and a null part never matches", async () => {
  const { id, update, storedCharacter } = await setupInventory();
  await update(GM, { hp: { current: 4 } });

  await update(ALICE, { hp: { current: 3 } }, { hp: { current: 4 } });

  expect(storedCharacter(id)?.hp).toEqual({ current: 3, max: 10 });
  expect(isCharChanged(await rejection(update(ALICE, {}, { coins: null })))).toBe(true);
});

test("expected values match a record of an older version as the client sees it", async () => {
  const { id, update, stored, storedCharacter } = await setupInventory();
  const { abilities: _abilities, deathRolls: _deathRolls, ...old } = storedCharacter(id)!;
  stored.set(`char:${id}`, JSON.stringify({ ...old, schemaVersion: 1 }));

  await update(ALICE, { notes: "New" }, { abilities: [], deathRolls: { successes: 0, failures: 0 } });

  expect(storedCharacter(id)?.notes).toBe("New");
});
