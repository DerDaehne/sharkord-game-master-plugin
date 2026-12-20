// Game content for the cards: short texts written for this project, game values and page
// references to the German edition. Imports from outside this folder are types only.
import type { AttributeKey } from "../contract";
import type { Language } from "../texts";
import { SKILLS } from "./skills";

export { SKILLS } from "./skills";

/** One text per language; the compiler refuses an entry that lacks one. */
export type Localized = Record<Language, string>;

export type SkillEntry = {
  /** stable across releases, kebab-case English */
  key: string;
  group: "core" | "weapon";
  attribute: AttributeKey;
  name: Localized;
  /** one or two sentences, at most 220 characters */
  text: Localized;
  /** printed page in the German rulebook */
  page: number;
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
const SKILL_BY_NAME = new Map<string, SkillEntry>(
  SKILLS.flatMap((skill) => Object.values(skill.name).map((name) => [normalizeName(name), skill] as const)),
);

/** The catalog skill a sheet entry names, in either language; undefined for a name the catalog does not know. */
export function findSkill(name: string): SkillEntry | undefined {
  return SKILL_BY_NAME.get(normalizeName(name));
}
