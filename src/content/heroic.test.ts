import { expect, test } from "bun:test";
import type { Skill } from "../contract";
import { LANGUAGES } from "../texts";
import { checkRequirement, findHeroic, HEROIC_ABILITIES, type HeroicEntry, normalizeName, SKILLS } from "./index";

const sentenceEnds = (text: string) => text.match(/[.!?](\s|$)/g)?.length ?? 0;

const requirementForm = ({ requirement }: HeroicEntry) => {
  if (requirement === null) return "none";
  return "skills" in requirement ? requirement.skills.join("|") : `any ${requirement.anyOf}`;
};

const countBy = (values: (string | number)[]) => {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
};

// Copied from the German chapter, page by page, not from the catalog.
const CHAPTER: Record<number, string[]> = {
  35: ["Adlerauge / Eagle Eye: 2 WP, awareness"],
  36: [
    "Beidhändiger Kampf / Dual Wield: 3 WP, any meleeWeapon",
    "Berserker / Berserker: 3 WP, any meleeWeapon",
    "Beschützer / Guardian: 2 WP, axes|hammers|swords",
    "Blitzschnell / Lightning Fast: 2 WP, evade",
    "Defensiv / Defensive: 3 WP, any meleeWeapon",
    "Doppelhieb / Double Slash: 3 WP, axes|swords",
    "Doppelschuss / Twin Shot: 3 WP, bows",
    "Drachentöter / Dragonslayer: 3 WP, any weapon",
    "Einsamer Wolf / Lone Wolf: none WP, bushcraft",
    "Eisenfaust / Iron Fist: 1 WP, brawling",
  ],
  37: [
    "Eiserner Griff / Iron Grip: 1 WP, brawling",
    "Furchtlos / Fearless: 2 WP, none",
    "Geistesblitz / Intuition: 3 WP, myths-and-legends",
    "Gerbermeister / Master Tanner: variable WP, crafting",
    "Geschossabwehr / Deflect Arrow: 1 WP, any meleeWeapon",
    "Goldnase / Treasure Hunter: 3 WP, bartering",
    "Hinterhältig / Backstabbing: 3 WP, knives",
    "Kameradenschwein / Weasel: 3 WP, evade",
    "Katzengleich / Catlike: variable WP, acrobatics",
    "Küchenmeister / Master Chef: 1 WP, none",
    "Kundschafter / Pathfinder: 1 WP, bushcraft",
    "Magiebegabung / Magic Talent: none WP, none",
  ],
  38: [
    "Meisterzauberer / Master Spellcaster: 3 WP, any magicSchool",
    "Menschenkenntnis / Insight: 2 WP, persuasion",
    "Meuchler / Assassin: 3 WP, knives",
    "Monsterjäger / Monster Hunter: 3 WP, beast-lore",
    "Musizieren / Musician: 3 WP, performance",
    "Quartiermeister / Quartermaster: 1 WP, bushcraft",
    "Robust / Robust: none WP, none",
    "Schildblock / Shield Block: 2 WP, any strMeleeWeapon",
    "Schlachtruf / Battle Cry: 3 WP, none",
    "Schlangenmensch / Contortionist: 1 WP, evade",
    "Schmiedemeister / Master Blacksmith: variable WP, crafting",
  ],
  39: [
    "Schnelle Beinarbeit / Fast Footwork: 3 WP, evade",
    "Schnelle Heilung / Fast Healer: 2 WP, none",
    "Schreinermeister / Master Carpenter: variable WP, crafting",
    "Seebeine / Sea Legs: 1 WP, swimming",
    "Tierbegleiter / Companion: 3 WP, hunting-and-fishing",
    "Verkleidung / Disguise: 2 WP, bluffing",
    "Veteran / Veteran: 1 WP, any weapon",
    "Willensstark / Focused: none WP, none",
    "Wuchtschlag / Massive Blow: 3 WP, any strMeleeWeapon",
    "Wurfarm / Throwing Arm: 2 WP, any meleeWeapon",
  ],
};

test("the catalog holds the German chapter's 44 heroic abilities with their names, pages, WP and requirements", () => {
  const rows = HEROIC_ABILITIES.map(
    (ability) => `${ability.page} ${ability.name.de} / ${ability.name.en}: ${ability.wp} WP, ${requirementForm(ability)}`,
  );
  const expected = Object.entries(CHAPTER).flatMap(([page, lines]) => lines.map((line) => `${page} ${line}`));

  expect(rows.sort()).toEqual(expected.sort());
  expect(HEROIC_ABILITIES.length).toBe(44);
});

test("WP costs and kinds of requirement are spread as in the German chapter, and every minimum is 12", () => {
  const kind = (ability: HeroicEntry) => {
    const { requirement } = ability;
    if (requirement === null || "anyOf" in requirement) return requirementForm(ability);
    return requirement.skills.length === 1 ? "one skill" : "one of several skills";
  };

  expect(countBy(HEROIC_ABILITIES.map((ability) => ability.wp))).toEqual({ 1: 9, 2: 9, 3: 18, none: 4, variable: 4 });
  expect(countBy(HEROIC_ABILITIES.map(kind))).toEqual({
    none: 7,
    "one skill": 25,
    "one of several skills": 2,
    "any meleeWeapon": 5,
    "any weapon": 2,
    "any strMeleeWeapon": 2,
    "any magicSchool": 1,
  });
  expect(countBy(HEROIC_ABILITIES.flatMap(({ requirement }) => (requirement ? [requirement.min] : [])))).toEqual({ 12: 37 });
});

test("every skill a requirement lists is a key of the skill catalog", () => {
  const known = new Set(SKILLS.map((skill) => skill.key));
  const listed = HEROIC_ABILITIES.flatMap(({ requirement }) => (requirement && "skills" in requirement ? requirement.skills : []));

  expect(listed.length).toBe(30);
  expect(listed.filter((key) => !known.has(key))).toEqual([]);
});

test("ability keys are unique kebab-case and in ascending order", () => {
  const keys = HEROIC_ABILITIES.map((ability) => ability.key);

  expect(keys.filter((key) => !/^[a-z]+(-[a-z]+)*$/.test(key))).toEqual([]);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys).toEqual([...keys].sort());
});

test("every ability has a name and a short text of one or two sentences and at most 220 characters in each language", () => {
  expect(LANGUAGES.length).toBe(2);
  const faults = HEROIC_ABILITIES.flatMap((ability) =>
    LANGUAGES.flatMap((language) => {
      const text = ability.text[language];
      const fine = ability.name[language].trim() !== "" && text.length <= 220 && [1, 2].includes(sentenceEnds(text));
      return fine ? [] : [`${ability.key} ${language}: ${text.length} characters, ${sentenceEnds(text)} sentences`];
    }),
  );

  expect(faults).toEqual([]);
});

test("no normalised name, in either language, belongs to two abilities", () => {
  const owners = HEROIC_ABILITIES.flatMap(({ key, name }) =>
    [...new Set(Object.values(name).map(normalizeName))].map((normalised) => ({ key, normalised })),
  );
  const counts = countBy(owners.map((owner) => owner.normalised));

  expect(owners.filter((owner) => counts[owner.normalised]! > 1)).toEqual([]);
});

test("an ability is found by its English or German name, whatever the case and spacing", () => {
  const names = ["Double Slash", "Doppelhieb", " double \t SLASH ", "DOPPELHIEB"];

  expect(names.map((name) => findHeroic(name)?.key)).toEqual(names.map(() => "double-slash"));
});

test("an unknown ability, a part of a name, a skill and the names of object properties find no ability", () => {
  const names = ["Moonwalk", "Double", "", "Swords", "__proto__", "constructor", "toString"];

  expect(names.filter((name) => findHeroic(name) !== undefined)).toEqual([]);
});

/** A sheet's skills; the attribute is deliberately not the catalog's, which alone decides. */
const sheet = (...skills: [name: string, value: number][]): Skill[] =>
  skills.map(([name, value]) => ({ name, attribute: "CHA", value, trained: false, advancement: false }));

const check = (ability: string, ...skills: [name: string, value: number][]) => checkRequirement(sheet(...skills), findHeroic(ability)!);

test("a single required skill is met from its minimum on and not below", () => {
  expect(check("Eagle Eye", ["Swords", 18], ["Awareness", 11])).toEqual({ best: { key: "awareness", value: 11 }, met: "no" });
  expect(check("Eagle Eye", ["Awareness", 12])).toEqual({ best: { key: "awareness", value: 12 }, met: "yes" });
});

test("the best of several fitting skills counts, wherever it stands on the sheet", () => {
  const swordsBest = { best: { key: "swords", value: 13 }, met: "yes" } as const;

  expect(check("Double Slash", ["Axes", 8], ["Swords", 13], ["Hammers", 17])).toEqual(swordsBest);
  expect(check("Double Slash", ["Swords", 13], ["Axes", 8])).toEqual(swordsBest);
});

test("two entries for the same skill, one in German, count with the better value", () => {
  expect(check("Eagle Eye", ["Awareness", 9], ["Wahrnehmung", 14])).toEqual({ best: { key: "awareness", value: 14 }, met: "yes" });
});

test("any melee weapon skill counts for a melee requirement, a ranged one does not", () => {
  expect(check("Berserker", ["Bögen", 18], ["Messer", 12], ["Sneaking", 17])).toEqual({ best: { key: "knives", value: 12 }, met: "yes" });
  expect(check("Berserker", ["Bows", 18], ["Crossbows", 18], ["Slings", 18])).toEqual({ best: null, met: "unknown" });
});

test("any weapon skill, ranged ones included, counts for a weapon requirement, a core skill does not", () => {
  expect(check("Veteran", ["Knives", 9], ["Bows", 12], ["Sneaking", 17])).toEqual({ best: { key: "bows", value: 12 }, met: "yes" });
});

test("only melee weapon skills the catalog binds to STR count for a STR melee requirement", () => {
  expect(check("Massive Blow", ["Knives", 18], ["Staves", 18], ["Bows", 18], ["Crafting", 18])).toEqual({ best: null, met: "unknown" });
  const fitting = SKILLS.filter(({ name }) => check("Massive Blow", [name.en, 12]).met === "yes").map((skill) => skill.key);
  expect(fitting).toEqual(["axes", "brawling", "hammers", "spears", "swords"]);
});

test("a magic school requirement names no value of the character's, because the sheet has no schools", () => {
  expect(check("Master Spellcaster", ["Swords", 18], ["Elementalism", 15])).toEqual({ best: null, met: "unknown" });
});

test("an ability without a requirement is met by any sheet", () => {
  expect(check("Fearless")).toEqual({ best: null, met: "yes" });
});

test("without a fitting skill the answer is unknown, while a value of 0 is a value and not enough", () => {
  expect(check("Eagle Eye", ["Swords", 18], ["Homemade Skill", 18])).toEqual({ best: null, met: "unknown" });
  expect(check("Eagle Eye", ["Awareness", 0])).toEqual({ best: { key: "awareness", value: 0 }, met: "no" });
});
