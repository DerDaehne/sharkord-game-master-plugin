import { expect, test } from "bun:test";
import { splitError } from "../client/character-list";
import { CHARACTER_SCHEMA_VERSION, type Character } from "../contract";
import { SINGLE_LINE_LIMITS, TEXT_LIMITS } from "../text-limits.fixture";
import { applyPatch, CharacterError, newCharacter, publicState, readStoredCharacter } from "./character-schema";

const ID = "7:3f1c2a9e-8b4d-4e21-9c6a-2d5f0b7e1a44";
const FIELD_PREFIX = /^[\w.\[\]]+: /;

function base(): Character {
  return {
    ...newCharacter(ID, 7),
    name: "Ylva",
    skills: [{ name: "Sneaking", attribute: "AGL", value: 12, trained: true, advancement: false }],
    abilities: [{ name: "Keen nose", kind: "innate", wpCost: "" }],
    weapons: [{ name: "Bow", grip: "2h", range: "100", damage: "d12", durability: 6, features: "" }],
    armor: { name: "Leather", rating: 1 },
    gear: [{ name: "Rope", quantity: 1 }],
  };
}

const skill = base().skills[0]!;
const ability = base().abilities[0]!;
const weapon = base().weapons[0]!;
const text = (length: number) => "x".repeat(length);

// [field path the rejection names, what is wrong, patch]
const invalidPatches: [string, string, unknown][] = [
  ["patch", "a patch that is no object", null],
  ["schemaVersion", "a server field", { schemaVersion: 1 }],
  ["id", "a server field", { id: ID }],
  ["ownerUserId", "a server field", { ownerUserId: 8 }],
  ["foo", "an unknown field", { foo: 1 }],
  ["patch", "an unknown field that is no identifier", { "a b": 1 }],
  ["name", "an empty name", { name: "" }],
  ["name", "a blank name", { name: "   " }],
  ["name", "a name over 60 characters", { name: text(61) }],
  ["name", "a name that is no text", { name: 5 }],
  ["name", "a control character", { name: "a\u0001" }],
  ["name", "a line break outside the notes", { name: "a\nb" }],
  ["name", "a lone surrogate", { name: "a\ud800" }],
  ["kin", "kin over 40 characters", { kin: text(41) }],
  ["profession", "profession over 40 characters", { profession: text(41) }],
  ["age", "age over 20 characters", { age: text(21) }],
  ["weakness", "weakness over 200 characters", { weakness: text(201) }],
  ["memento", "memento over 200 characters", { memento: text(201) }],
  ["notes", "notes over 4000 characters", { notes: text(4001) }],
  ["notes", "a control character in the notes", { notes: "a\u0000" }],
  ["attributes.STR", "an attribute below 3", { attributes: { STR: 2 } }],
  ["attributes.CHA", "an attribute above 18", { attributes: { CHA: 19 } }],
  ["attributes.INT", "a fractional attribute", { attributes: { INT: 10.5 } }],
  ["attributes.FOO", "an unknown attribute", { attributes: { FOO: 10 } }],
  ["attributes", "attributes that are no object", { attributes: "x" }],
  ["conditions.dazed", "a condition that is no boolean", { conditions: { dazed: "yes" } }],
  ["hp.max", "hp.max of 0", { hp: { max: 0 } }],
  ["wp.max", "wp.max above 30", { wp: { max: 31 } }],
  ["hp.current", "a negative hp.current", { hp: { current: -1 } }],
  ["hp.current", "hp.max lowered below hp.current", { hp: { max: 5 } }],
  ["wp.current", "wp.current above wp.max", { wp: { current: 11 } }],
  ["hp.temp", "an unknown pool field", { hp: { temp: 1 } }],
  ["hp", "a pool that is no object", { hp: 5 }],
  ["deathRolls.successes", "death roll successes above 3", { deathRolls: { successes: 4 } }],
  ["deathRolls.failures", "negative death roll failures", { deathRolls: { failures: -1 } }],
  ["deathRolls.failures", "fractional death roll failures", { deathRolls: { failures: 1.5 } }],
  ["deathRolls.successes", "death roll successes that are no number", { deathRolls: { successes: "2" } }],
  ["deathRolls.failures", "missing death roll failures", { deathRolls: { failures: undefined } }],
  ["deathRolls.extra", "an unknown death roll field", { deathRolls: { extra: 1 } }],
  ["deathRolls", "death rolls that are no object", { deathRolls: 2 }],
  ["movement", "movement above 30", { movement: 31 }],
  ["damageBonus.STR", "an unknown damage bonus", { damageBonus: { STR: "d8" } }],
  ["damageBonus.CON", "a damage bonus for another attribute", { damageBonus: { CON: "d4" } }],
  ["skills", "skills that are no list", { skills: {} }],
  ["skills", "more than 60 skills", { skills: Array(61).fill(skill) }],
  ["skills[0].name", "an empty skill name", { skills: [{ ...skill, name: "" }] }],
  ["skills[0].attribute", "an unknown skill attribute", { skills: [{ ...skill, attribute: "XYZ" }] }],
  ["skills[0].value", "a skill value above 20", { skills: [{ ...skill, value: 21 }] }],
  ["skills[0].trained", "trained that is no boolean", { skills: [{ ...skill, trained: "y" }] }],
  ["skills[0].advancement", "a missing advancement", { skills: [{ ...skill, advancement: undefined }] }],
  ["skills[1].extra", "an unknown skill field", { skills: [skill, { ...skill, extra: 1 }] }],
  ["abilities", "abilities that are no list", { abilities: {} }],
  ["abilities", "more than 20 abilities", { abilities: Array(21).fill(ability) }],
  ["abilities[0].name", "an empty ability name", { abilities: [{ ...ability, name: "" }] }],
  ["abilities[0].name", "an ability name over 40 characters", { abilities: [{ ...ability, name: text(41) }] }],
  ["abilities[0].kind", "an ability kind sent as its shown text", { abilities: [{ ...ability, kind: "Heroic" }] }],
  ["abilities[0].kind", "a missing ability kind", { abilities: [{ name: ability.name, wpCost: ability.wpCost }] }],
  ["abilities[0].wpCost", "a WP cost over 20 characters", { abilities: [{ ...ability, wpCost: text(21) }] }],
  ["abilities[0].wpCost", "a WP cost that is a number", { abilities: [{ ...ability, wpCost: 3 }] }],
  ["abilities[1].extra", "an unknown ability field", { abilities: [ability, { ...ability, extra: 1 }] }],
  ["weapons", "more than 10 weapons", { weapons: Array(11).fill(weapon) }],
  ["weapons[0].name", "a weapon name over 40 characters", { weapons: [{ ...weapon, name: text(41) }] }],
  ["weapons[0].grip", "an unknown grip", { weapons: [{ ...weapon, grip: "3h" }] }],
  ["weapons[0].range", "a range over 20 characters", { weapons: [{ ...weapon, range: text(21) }] }],
  ["weapons[0].damage", "a damage over 20 characters", { weapons: [{ ...weapon, damage: text(21) }] }],
  ["weapons[0].durability", "durability above 99", { weapons: [{ ...weapon, durability: 100 }] }],
  ["weapons[0].features", "features over 200 characters", { weapons: [{ ...weapon, features: text(201) }] }],
  ["armor.name", "an empty armor name", { armor: { name: "", rating: 1 } }],
  ["armor.rating", "an armor rating above 20", { armor: { name: "Mail", rating: 21 } }],
  ["helmet", "a helmet that is no object", { helmet: "x" }],
  ["gear", "more than 50 gear items", { gear: Array(51).fill({ name: "Rope", quantity: 1 }) }],
  ["gear[0].name", "a gear name over 60 characters", { gear: [{ name: text(61), quantity: 1 }] }],
  ["gear[0].quantity", "a quantity of 0", { gear: [{ name: "Rope", quantity: 0 }] }],
  ["gear[0].quantity", "a quantity above 999", { gear: [{ name: "Rope", quantity: 1000 }] }],
  ["coins.gold", "gold above 99 999", { coins: { gold: 100_000 } }],
  ["coins.silver", "negative silver", { coins: { silver: -1 } }],
  ["coins.copper", "fractional copper", { coins: { copper: 1.5 } }],
];

for (const [path, wrong, patch] of invalidPatches) {
  test(`${path}: ${wrong} is rejected with the field path and the character stays unchanged`, () => {
    const character = base();
    const before = structuredClone(character);

    let message = "";
    try {
      applyPatch(character, patch);
    } catch (error) {
      expect(error).toBeInstanceOf(CharacterError);
      message = (error as Error).message;
    }

    expect(message).toMatch(FIELD_PREFIX);
    expect(message.startsWith(`${path}: `)).toBe(true);
    expect(character).toEqual(before);
  });
}

function rejection(attempt: () => unknown): string {
  try {
    attempt();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("NOT_REJECTED: the attempt was accepted");
}

const SENTENCE = /^[A-Z][^]*\.$/;
/** a path like "hp.max" or "skills[0].name" inside the text */
const FIELD_PATH = /\w[.[]\w/;
/** prefixes that lead to no single value of the sheet, so the client shows their message for the whole form */
const FORM_LEVEL = new Set([
  ...["patch", "foo", "attributes", "attributes.FOO", "hp", "hp.temp", "deathRolls", "deathRolls.extra", "damageBonus.CON", "skills", "skills[1].extra"],
  ...["abilities", "abilities[1].extra", "weapons", "helmet", "gear"],
]);

for (const [path, wrong, patch] of invalidPatches) {
  test(`${path}: the message for ${wrong} is a sentence without a field path, shown as is at its field`, () => {
    const message = rejection(() => applyPatch(base(), patch));
    const text = message.slice(`${path}: `.length);

    expect(text).toMatch(SENTENCE);
    expect(text).not.toMatch(FIELD_PATH);
    expect(text).not.toContain(path);
    const shown = FORM_LEVEL.has(path) ? { errors: {}, formError: message } : { errors: { [path]: text } };
    expect(splitError(message, base())).toEqual(shown);
  });
}

test("the length rules read as sentences, without a lower bound of 0", () => {
  expect(rejection(() => applyPatch(base(), { notes: text(4001) }))).toBe("notes: Must be at most 4000 characters long.");
  expect(rejection(() => applyPatch(base(), { name: "" }))).toBe("name: Must be 1 to 60 characters long.");
});

test("too many abilities and an unknown kind are refused in the words of the other lists and choices", () => {
  expect(rejection(() => applyPatch(base(), { abilities: Array(21).fill(ability) }))).toBe("abilities: Must have at most 20 entries.");
  expect(rejection(() => applyPatch(base(), { abilities: [{ ...ability, kind: "spell" }] }))).toBe("abilities[0].kind: Must be one of innate, heroic.");
});

test("20 abilities with names of 1 and 40 characters and WP costs from empty to 20 characters are accepted", () => {
  const edges = [
    { name: "x", kind: "innate", wpCost: "" },
    { name: text(40), kind: "heroic", wpCost: text(20) },
  ] as const;
  const abilities = Array.from({ length: 20 }, (_, index) => edges[index % 2]!);

  expect(applyPatch(base(), { abilities }).abilities).toEqual(abilities);
});

test("a patch with abilities replaces the whole list, and one without them keeps it", () => {
  const two = { ...base(), abilities: [ability, { name: "Iron will", kind: "heroic" as const, wpCost: "3" }] };
  const replacement = [{ name: "Fast learner", kind: "heroic" as const, wpCost: "variabel" }];

  expect(applyPatch(two, { abilities: replacement }).abilities).toEqual(replacement);
  expect(applyPatch(two, { name: "Ylva" }).abilities).toEqual(two.abilities);
});

test("the refusals of a stored character are whole sentences without a prefix", () => {
  const newer = rejection(() => readStoredCharacter({ ...base(), schemaVersion: CHARACTER_SCHEMA_VERSION + 1 }, ID));
  const invalid = rejection(() => readStoredCharacter({ ...base(), name: "" }, ID));
  const foreign = rejection(() => readStoredCharacter(base(), "8:3f1c2a9e-8b4d-4e21-9c6a-2d5f0b7e1a44"));

  expect(newer).toBe("This character was saved by a newer plugin version. Update the plugin.");
  expect(invalid).toBe("This character's stored data is invalid. Ask the game master to delete it.");
  expect(foreign).toBe(invalid);
  for (const message of [newer, invalid, foreign]) {
    expect(message).toMatch(SENTENCE);
    expect(/^\w+: /.test(message)).toBe(false);
    expect(splitError(message, base())).toEqual({ errors: {}, formError: message });
  }
});

test("a valid patch replaces lists and texts and merges pools one level deep", () => {
  const patched = applyPatch(base(), {
    name: "Ylva Grünwald",
    notes: "line one\nline two",
    hp: { current: 6 },
    gear: [],
    armor: null,
  });

  expect(patched.name).toBe("Ylva Grünwald");
  expect(patched.notes).toBe("line one\nline two");
  expect(patched.hp).toEqual({ current: 6, max: 10 });
  expect(patched.gear).toEqual([]);
  expect(patched.armor).toBeNull();
  expect(patched.skills).toEqual(base().skills);
});

test("a stored character from a newer plugin version is refused as not found", () => {
  expect(() => readStoredCharacter({ ...base(), schemaVersion: CHARACTER_SCHEMA_VERSION + 1 }, ID)).toThrow(/^[A-Z][^:]*\.$/);
});

test("a stored character without schemaVersion is refused as not found", () => {
  const { schemaVersion: _, ...withoutVersion } = base();

  expect(() => readStoredCharacter(withoutVersion, ID)).toThrow(/^[A-Z][^:]*\.$/);
});

test("a stored character under another owner's key is refused as not found", () => {
  const foreignKey = "8:3f1c2a9e-8b4d-4e21-9c6a-2d5f0b7e1a44";

  expect(() => readStoredCharacter(base(), foreignKey)).toThrow(/^[A-Z][^:]*\.$/);
  expect(readStoredCharacter(base(), ID)).toEqual(base());
});

test("a stored character with a malformed id is refused as not found, even under that same key", () => {
  expect(() => readStoredCharacter({ ...base(), id: "7:x" }, "7:x")).toThrow(/^[A-Z][^:]*\.$/);
});

test("a new character starts with no abilities", () => {
  expect(newCharacter(ID, 7).abilities).toEqual([]);
});

const NO_DEATH_ROLLS = { successes: 0, failures: 0 };
/** At 0 of 10 HP with 2 successes and 2 failures. */
const dying = (): Character => ({ ...base(), hp: { current: 0, max: 10 }, deathRolls: { successes: 2, failures: 2 } });

test("a new character starts with no death rolls", () => {
  expect(newCharacter(ID, 7).deathRolls).toEqual(NO_DEATH_ROLLS);
});

test("a death roll count of 0 and of 3 is accepted at 0 HP, and the count the patch leaves out stays", () => {
  expect(applyPatch(dying(), { deathRolls: { failures: 3 } }).deathRolls).toEqual({ successes: 2, failures: 3 });
  expect(applyPatch(dying(), { deathRolls: { successes: 0 } }).deathRolls).toEqual({ successes: 0, failures: 2 });
});

test("a death roll count over 3 is refused with its limits, above 0 HP too and in the patch that heals", () => {
  const refusal = "deathRolls.failures: Must be a whole number from 0 to 3.";
  const healthy = { ...base(), hp: { current: 5, max: 10 } };

  expect(rejection(() => applyPatch(dying(), { deathRolls: { failures: 4 } }))).toBe(refusal);
  expect(rejection(() => applyPatch(healthy, { deathRolls: { failures: 9 } }))).toBe(refusal);
  expect(rejection(() => applyPatch(dying(), { hp: { current: 4 }, deathRolls: { failures: 9 } }))).toBe(refusal);
});

test("HP above 0 sets both death roll counts back to 0 and leaves the character it started from as it was", () => {
  const before = dying();

  expect(applyPatch(before, { hp: { current: 1 } }).deathRolls).toEqual(NO_DEATH_ROLLS);
  expect(before).toEqual(dying());
});

test("a valid death roll count sent above 0 HP is stored as 0 without an error", () => {
  expect(applyPatch(base(), { deathRolls: { successes: 1, failures: 2 } }).deathRolls).toEqual(NO_DEATH_ROLLS);
});

test.each([
  ["the notes", { notes: "x" }],
  ["the HP maximum", { hp: { max: 20 } }],
  ["HP set to 0 again", { hp: { current: 0 } }],
  ["a condition", { conditions: { dazed: true } }],
])("a change of %s at 0 HP keeps the death rolls", (_, patch) => {
  expect(applyPatch(dying(), patch).deathRolls).toEqual({ successes: 2, failures: 2 });
});

test("the public state holds name, pools and only the active conditions in their fixed order", () => {
  const character = { ...base(), conditions: { ...base().conditions, scared: true, exhausted: true } };

  expect(publicState(character)).toEqual({
    characterId: ID,
    name: "Ylva",
    hp: { current: 10, max: 10 },
    wp: { current: 10, max: 10 },
    conditions: ["exhausted", "scared"],
  });
});

/** One valid entry for each list and slot that holds a text. */
const entries: Record<string, object> = {
  skills: skill,
  abilities: ability,
  weapons: weapon,
  armor: { name: "Leather", rating: 1 },
  helmet: { name: "Cap", rating: 1 },
  gear: { name: "Rope", quantity: 1 },
};

/** The patch that sets the one text at a path like "name", "armor.name" or "skills[0].name". */
function textPatch(path: string, value: string): Record<string, unknown> {
  const [, key, inList, field] = /^(\w+)(\[0\])?(?:\.(\w+))?$/.exec(path)!;
  if (field === undefined) return { [key!]: value };
  const entry = { ...entries[key!], [field]: value };
  return { [key!]: inList ? [entry] : entry };
}

test("the limits table holds the 16 single-line fields and the notes", () => {
  expect(SINGLE_LINE_LIMITS.length).toBe(16);
  expect(TEXT_LIMITS.map((limit) => limit.path)).toEqual([...SINGLE_LINE_LIMITS.map((limit) => limit.path), "notes"]);
  expect(new Set(TEXT_LIMITS.map((limit) => limit.path)).size).toBe(17);
});

test.each(SINGLE_LINE_LIMITS)("$path refuses a line feed", ({ path }) => {
  expect(rejection(() => applyPatch(base(), textPatch(path, "a\nb")))).toBe(`${path}: Contains characters that are not allowed.`);
});

test.each(SINGLE_LINE_LIMITS)("$path refuses a carriage return", ({ path }) => {
  expect(rejection(() => applyPatch(base(), textPatch(path, "a\rb")))).toBe(`${path}: Contains characters that are not allowed.`);
});

test("the notes take a line feed and refuse a carriage return", () => {
  expect(applyPatch(base(), { notes: "a\nb" }).notes).toBe("a\nb");
  expect(rejection(() => applyPatch(base(), { notes: "a\rb" }))).toBe("notes: Contains characters that are not allowed.");
});

test.each(TEXT_LIMITS)("$path takes a text of its greatest length and refuses one character more", ({ path, min, max }) => {
  const longest = textPatch(path, text(max));
  const allowed = min === 0 ? `at most ${max}` : `${min} to ${max}`;

  expect(applyPatch(base(), longest)).toMatchObject(longest);
  expect(rejection(() => applyPatch(base(), textPatch(path, text(max + 1))))).toBe(`${path}: Must be ${allowed} characters long.`);
});

for (const [path, wrong, patch] of invalidPatches) {
  test(`${path}: the German message for ${wrong} keeps the path in front and is a German sentence shown at the same place`, () => {
    let error: unknown;
    try {
      applyPatch(base(), patch);
    } catch (thrown) {
      error = thrown;
    }
    const [english, german] = (["en", "de"] as const).map((language) => (error as CharacterError).textIn(language)) as [string, string];
    const sentence = german.slice(`${path}: `.length);

    expect({ english, front: german.startsWith(`${path}: `), differs: german !== english, sentence: SENTENCE.test(sentence), path: FIELD_PATH.test(sentence) }).toEqual({
      english: (error as Error).message,
      front: true,
      differs: true,
      sentence: true,
      path: false,
    });
    expect(splitError(german, base())).toEqual(FORM_LEVEL.has(path) ? { errors: {}, formError: german } : { errors: { [path]: sentence } });
  });
}
