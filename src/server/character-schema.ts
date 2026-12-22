import { isDeepStrictEqual } from "node:util";
import {
  ABILITY_KINDS,
  ATTRIBUTE_KEYS,
  CHARACTER_SCHEMA_VERSION,
  CONDITION_ATTRIBUTE,
  MAX_DEATH_ROLLS,
  type Character,
  type ConditionKey,
  type MergedObjectKey,
  type PublicCharacterState,
} from "../contract";
import { TextError, type Texts } from "../texts";

/** A rejection the client shows as is: "<field path>: <sentence>" for one field, a whole sentence (empty path) otherwise. */
export class CharacterError extends TextError {}

type Check = (value: unknown, path: string) => void;
type Sentence = (t: Texts) => string;

const fail = (path: string, sentence: Sentence): never => {
  throw new CharacterError(path, sentence);
};

const CONTROL_CHARACTERS = /[\u0000-\u001f]/;
const CONTROL_CHARACTERS_BUT_NEWLINE = /[\u0000-\u0009\u000b-\u001f]/;

function text(min: number, max: number, options: { multiline?: boolean; notBlank?: boolean } = {}): Check {
  const forbidden = options.multiline ? CONTROL_CHARACTERS_BUT_NEWLINE : CONTROL_CHARACTERS;
  return (value, path) => {
    if (typeof value !== "string") return fail(path, (t) => t.server.fields.text);
    if (value.length < min || value.length > max) fail(path, (t) => (min === 0 ? t.server.fields.atMost(max) : t.server.fields.between(min, max)));
    if (options.notBlank && value.trim() === "") fail(path, (t) => t.server.fields.notBlank);
    if (!value.isWellFormed() || forbidden.test(value)) fail(path, (t) => t.server.fields.badCharacters);
  };
}

function int(min: number, max: number): Check {
  return (value, path) => {
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
      fail(path, (t) => t.server.fields.wholeNumberFrom(min, max));
    }
  };
}

const bool: Check = (value, path) => {
  if (typeof value !== "boolean") fail(path, (t) => t.server.fields.trueOrFalse);
};

function oneOf(values: readonly string[]): Check {
  return (value, path) => {
    if (!values.includes(value as string)) fail(path, (t) => t.server.fields.oneOf(values.join(", ")));
  };
}

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const join = (path: string, key: string) => (path === "" ? key : `${path}.${key}`);

// A key that is no identifier would break the "<path>: " prefix, so it is
// reported at its parent instead.
function failUnknownKey(path: string, key: string): never {
  if (/^\w+$/.test(key)) return fail(join(path, key), (t) => t.server.fields.unknown);
  return fail(path === "" ? "patch" : path, (t) => t.server.fields.unknownNamed(JSON.stringify(key)));
}

/** All keys of `shape` are required and no other key is allowed. */
function record(shape: Record<string, Check>): Check {
  return (value, at) => {
    if (!isPlainObject(value)) return fail(at || "patch", (t) => t.server.fields.object);
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(shape, key)) failUnknownKey(at, key);
    }
    for (const [key, check] of Object.entries(shape)) check(value[key], join(at, key));
  };
}

function list(max: number, item: Check): Check {
  return (value, path) => {
    if (!Array.isArray(value)) return fail(path, (t) => t.server.fields.list);
    if (value.length > max) fail(path, (t) => t.server.fields.atMostEntries(max));
    value.forEach((entry, index) => item(entry, `${path}[${index}]`));
  };
}

const nullable =
  (check: Check): Check =>
  (value, path) => {
    if (value !== null) check(value, path);
  };

const everyKey = (keys: readonly string[], check: Check) => Object.fromEntries(keys.map((key) => [key, check]));

const CONDITION_KEYS = Object.keys(CONDITION_ATTRIBUTE) as ConditionKey[];

const pool: Check = (value, path) => {
  record({ current: int(0, 30), max: int(1, 30) })(value, path);
  const { current, max } = value as { current: number; max: number };
  // Named as the sheet labels it ("HP max"): the message must not repeat a field path.
  if (current > max) fail(`${path}.current`, (t) => t.server.fields.poolCurrent(t.sheet.poolMax(t.pools[path as "hp" | "wp"]), max));
};

const protection = record({ name: text(1, 40), rating: int(0, 20) });

const editableShape: Record<string, Check> = {
  name: text(1, 60, { notBlank: true }),
  kin: text(0, 40),
  profession: text(0, 40),
  age: text(0, 20),
  weakness: text(0, 200),
  memento: text(0, 200),
  attributes: record(everyKey(ATTRIBUTE_KEYS, int(3, 18))),
  conditions: record(everyKey(CONDITION_KEYS, bool)),
  hp: pool,
  deathRolls: record(everyKey(["successes", "failures"], int(0, MAX_DEATH_ROLLS))),
  wp: pool,
  movement: int(0, 30),
  damageBonus: record(everyKey(["STR", "AGL"], oneOf(["none", "d4", "d6"]))),
  skills: list(
    60,
    record({ name: text(1, 40), attribute: oneOf(ATTRIBUTE_KEYS), value: int(0, 20), trained: bool, advancement: bool }),
  ),
  abilities: list(20, record({ name: text(1, 40), kind: oneOf(ABILITY_KINDS), wpCost: text(0, 20) })),
  weapons: list(
    10,
    record({
      name: text(1, 40),
      grip: oneOf(["1h", "2h"]),
      range: text(0, 20),
      damage: text(0, 20),
      durability: int(0, 99),
      features: text(0, 200),
    }),
  ),
  armor: nullable(protection),
  helmet: nullable(protection),
  gear: list(50, record({ name: text(1, 60), quantity: int(1, 999) })),
  coins: record(everyKey(["gold", "silver", "copper"], int(0, 99_999))),
  notes: text(0, 4000, { multiline: true }),
};

const SERVER_FIELDS = ["schemaVersion", "id", "ownerUserId"] as const;
const MERGED_OBJECTS: MergedObjectKey[] = ["hp", "deathRolls", "wp", "attributes", "conditions", "damageBonus", "coins"];
const CHARACTER_ID = /^\d+:[0-9a-f-]{36}$/;

// A patch cannot set these fields, so only stored data fails here, and
// readStoredCharacter words that refusal itself.
const unreadable = (path: string): never => {
  throw new Error(path);
};

const serverShape: Record<string, Check> = {
  schemaVersion: (value, path) => value === CHARACTER_SCHEMA_VERSION || unreadable(path),
  id: (value, path) => isCharacterId(value) || unreadable(path),
  ownerUserId: int(1, Number.MAX_SAFE_INTEGER),
};

const validateCharacter = record({ ...serverShape, ...editableShape });

export function newCharacter(id: string, ownerUserId: number): Character {
  return {
    schemaVersion: CHARACTER_SCHEMA_VERSION,
    id,
    ownerUserId,
    name: "",
    kin: "",
    profession: "",
    age: "",
    weakness: "",
    memento: "",
    attributes: { STR: 10, CON: 10, AGL: 10, INT: 10, WIL: 10, CHA: 10 },
    conditions: { exhausted: false, sickly: false, dazed: false, angry: false, scared: false, disheartened: false },
    hp: { current: 10, max: 10 },
    deathRolls: { successes: 0, failures: 0 },
    wp: { current: 10, max: 10 },
    movement: 10,
    damageBonus: { STR: "none", AGL: "none" },
    skills: [],
    abilities: [],
    weapons: [],
    armor: null,
    helmet: null,
    gear: [],
    coins: { gold: 0, silver: 0, copper: 0 },
    notes: "",
  };
}

/** The patched character, validated whole and without death rolls above 0 HP; throws a CharacterError and leaves `base` untouched otherwise. */
export function applyPatch(base: Character, patch: unknown): Character {
  if (!isPlainObject(patch)) return fail("patch", (t) => t.server.fields.object);
  for (const key of SERVER_FIELDS) {
    if (Object.hasOwn(patch, key)) fail(key, (t) => t.server.fields.serverSets);
  }
  const merged: Record<string, unknown> = { ...base, ...patch };
  // Anything but an object stays as sent and fails the validation below.
  for (const key of MERGED_OBJECTS) {
    const part = patch[key];
    if (isPlainObject(part)) merged[key] = { ...base[key], ...part };
  }
  validateCharacter(merged, "");
  const character = merged as Character;
  // After the validation: a bad count is refused at any HP, never reset in silence.
  return character.hp.current > 0 ? { ...character, deathRolls: { successes: 0, failures: 0 } } : character;
}

/** Refuses unless `stored` holds every value `expected` names: a MERGED_OBJECTS field per subfield, any other one whole. */
export function checkExpected(stored: Character, expected: unknown) {
  if (!isPlainObject(expected)) return fail("expected", (t) => t.server.fields.object);
  const current: Record<string, unknown> = { ...stored };
  for (const [key, value] of Object.entries(expected)) {
    const merged = (MERGED_OBJECTS as string[]).includes(key) && isPlainObject(value);
    // As applyPatch merges a part, so subfields it leaves out never differ.
    const wanted = merged ? { ...(current[key] as object), ...value } : value;
    if (!isDeepStrictEqual(current[key], wanted)) fail("CHAR_CHANGED", (t) => t.server.characters.changed);
  }
}

export function isCharacterId(value: unknown): value is string {
  return typeof value === "string" && CHARACTER_ID.test(value);
}

export const ownerOf = (characterId: string) => Number(characterId.slice(0, characterId.indexOf(":")));

type StoredRecord = Record<string, unknown>;

/** Step v turns a record of version v into one of version v + 1: a new object, its input left as it was. */
const MIGRATIONS: Record<number, (old: StoredRecord) => StoredRecord> = {
  1: (old) => ({ ...old, schemaVersion: 2, abilities: [] }),
  2: (old) => ({ ...old, schemaVersion: 3, deathRolls: { successes: 0, failures: 0 } }),
};

const isOlderVersion = (version: unknown): version is number =>
  Number.isInteger(version) && (version as number) >= 1 && (version as number) < CHARACTER_SCHEMA_VERSION;

// Nothing is written back here: the next save stores the migrated record. The loop counts the
// version itself, so a step that forgets to raise it fails the validation instead of hanging the server.
function migrate(stored: StoredRecord): StoredRecord {
  if (!isOlderVersion(stored.schemaVersion)) return stored;
  let record = stored;
  for (let version = stored.schemaVersion; version < CHARACTER_SCHEMA_VERSION; version++) record = MIGRATIONS[version]!(record);
  return record;
}

const invalidRecord: Sentence = (t) => t.server.characters.invalid;

/** A stored value as a character of the current version, or a CharacterError when it is unusable or does not belong under `characterId`. */
export function readStoredCharacter(value: unknown, characterId: string): Character {
  const version = isPlainObject(value) ? value.schemaVersion : undefined;
  if (typeof version === "number" && version > CHARACTER_SCHEMA_VERSION) {
    throw new CharacterError("", (t) => t.server.characters.newerVersion);
  }
  const current = isPlainObject(value) ? migrate(value) : value;
  try {
    validateCharacter(current, "");
  } catch {
    throw new CharacterError("", invalidRecord);
  }
  const character = current as Character;
  if (character.id !== characterId || character.ownerUserId !== ownerOf(characterId)) {
    throw new CharacterError("", invalidRecord);
  }
  return character;
}

export function publicState(character: Character): PublicCharacterState {
  return {
    characterId: character.id,
    name: character.name,
    hp: character.hp,
    wp: character.wp,
    conditions: CONDITION_KEYS.filter((key) => character.conditions[key]),
  };
}
