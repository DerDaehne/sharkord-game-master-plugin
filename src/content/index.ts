// Game content for the cards: short texts written for this project, game values and page
// references to the German edition. Imports from outside this folder are types only.
import type { AttributeKey, Skill } from "../contract";
import type { Language } from "../texts";
import { ARMOR } from "./armor";
import { GEAR } from "./gear";
import { HEROIC_ABILITIES } from "./heroic";
import { SKILLS } from "./skills";
import { WEAPONS } from "./weapons";

export { ARMOR } from "./armor";
export { GEAR } from "./gear";
export { HEROIC_ABILITIES } from "./heroic";
export { SKILLS } from "./skills";
export { WEAPONS } from "./weapons";

/** One text per language; the compiler refuses an entry that lacks one. */
export type Localized = Record<Language, string>;

export type SkillEntry = {
  /** stable across releases, kebab-case English */
  key: string;
  attribute: AttributeKey;
  name: Localized;
  /** one or two sentences, at most 220 characters */
  text: Localized;
  /** printed page in the German rulebook */
  page: number;
} & ({ group: "core" } | { group: "weapon"; melee: boolean });

export type SkillKey = SkillEntry["key"];

/** What an ability asks for: one of the listed skills, or any skill of a kind, at `min` or better. */
export type SkillRequirement =
  | { min: number; skills: SkillKey[] }
  | { min: number; anyOf: "meleeWeapon" | "weapon" | "strMeleeWeapon" | "magicSchool" };

export type HeroicEntry = {
  /** stable across releases, kebab-case English */
  key: string;
  name: Localized;
  /** one or two sentences, at most 220 characters */
  text: Localized;
  /** printed page in the German rulebook */
  page: number;
  wp: number | "none" | "variable";
  requirement: SkillRequirement | null;
};

/** The usual price of one piece, in at least one kind of coin. */
export type Price = {
  gold?: number;
  silver?: number;
  copper?: number;
  /** the coins are for each point of potency, as with poisons */
  perPotency?: true;
  /** the coins are the least it costs; a better piece costs more */
  orMore?: true;
};

export type WeaponEntry = {
  /** stable across releases, kebab-case English */
  key: string;
  name: Localized;
  /** one or two sentences, at most 220 characters */
  text: Localized;
  /** printed page in the German rulebook */
  page: number;
  /** the weapon skill it is used with; null: no skill of its own, any STR-based melee skill can be used */
  skill: SkillKey | null;
  /** strength requirement; null for a weapon without one */
  str: number | null;
  /** null for a weapon nobody sells */
  price: Price | null;
};

export type ArmorEntry = {
  /** stable across releases, kebab-case English */
  key: string;
  /** a suit of armor or a helmet; the sheet has one place for each */
  slot: "armor" | "helmet";
  name: Localized;
  /** one or two sentences, at most 220 characters */
  text: Localized;
  /** printed page in the German rulebook */
  page: number;
  price: Price;
};

export type GearEntry = {
  /** stable across releases, kebab-case English */
  key: string;
  name: Localized;
  /** one or two sentences, at most 220 characters */
  text: Localized;
  /** printed page in the German rulebook */
  page: number;
  price: Price;
};

/** NFKC, lower case, "&" and the whole words "und" and "and" as one word, whitespace collapsed and trimmed; umlauts stay. */
export function normalizeName(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("&", " and ")
    .replace(/(?<![\p{L}\p{N}])und(?![\p{L}\p{N}])/gu, "and")
    .replace(/\s+/g, " ")
    .trim();
}

// A Map, not an object: a typed name such as "__proto__" or "constructor" must find nothing.
function indexByName<Entry extends { name: Localized }>(entries: readonly Entry[]): Map<string, Entry> {
  return new Map(entries.flatMap((entry) => Object.values(entry.name).map((name) => [normalizeName(name), entry] as const)));
}

const SKILL_BY_NAME = indexByName(SKILLS);

/** The catalog skill a sheet entry names, in either language; undefined for a name the catalog does not know. */
export function findSkill(name: string): SkillEntry | undefined {
  return SKILL_BY_NAME.get(normalizeName(name));
}

const HEROIC_BY_NAME = indexByName(HEROIC_ABILITIES);

/** The heroic ability a sheet entry names, in either language; undefined for a name the catalog does not know. */
export function findHeroic(name: string): HeroicEntry | undefined {
  return HEROIC_BY_NAME.get(normalizeName(name));
}

export type RequirementCheck = {
  /** the character's best skill that fits the requirement */
  best: { key: SkillKey; value: number } | null;
  /** "unknown" when the sheet has no fitting skill */
  met: "yes" | "no" | "unknown";
};

/** Holds a character's skills against an ability's requirement; the catalog, not the sheet, says what a skill is. */
export function checkRequirement(skills: readonly Skill[], { requirement }: HeroicEntry): RequirementCheck {
  if (requirement === null) return { best: null, met: "yes" };
  const best = bestFitting(skills, requirement);
  if (best === null) return { best, met: "unknown" };
  return { best, met: best.value >= requirement.min ? "yes" : "no" };
}

/** The character's best skill among those a requirement names, whatever its minimum. */
export function bestFitting(skills: readonly Skill[], requirement: SkillRequirement): RequirementCheck["best"] {
  let best: RequirementCheck["best"] = null;
  for (const { name, value } of skills) {
    const entry = findSkill(name);
    if (!entry || !fits(entry, requirement)) continue;
    if (best === null || value > best.value) best = { key: entry.key, value };
  }
  return best;
}

function fits(skill: SkillEntry, requirement: SkillRequirement): boolean {
  if ("skills" in requirement) return requirement.skills.includes(skill.key);
  if (skill.group !== "weapon") return false;
  switch (requirement.anyOf) {
    case "weapon":
      return true;
    case "meleeWeapon":
      return skill.melee;
    case "strMeleeWeapon":
      return skill.melee && skill.attribute === "STR";
    case "magicSchool":
      return false; // the sheet has no magic schools
  }
}

const WEAPON_BY_NAME = indexByName(WEAPONS);

/** The catalog weapon a sheet entry names, in either language; undefined for a name the catalog does not know. */
export function findWeapon(name: string): WeaponEntry | undefined {
  return WEAPON_BY_NAME.get(normalizeName(name));
}

const ARMOR_BY_NAME = indexByName(ARMOR);

/** The catalog armor or helmet a sheet entry names, in either language; a name from the other slot finds nothing. */
export function findArmor(slot: ArmorEntry["slot"], name: string): ArmorEntry | undefined {
  const entry = ARMOR_BY_NAME.get(normalizeName(name));
  return entry?.slot === slot ? entry : undefined;
}

const GEAR_BY_NAME = indexByName(GEAR);

/** The catalog item an inventory entry names, in either language; undefined for a name the catalog does not know. */
export function findGear(name: string): GearEntry | undefined {
  return GEAR_BY_NAME.get(normalizeName(name));
}
