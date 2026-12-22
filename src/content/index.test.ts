import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { LANGUAGES, type Language } from "../texts";
import { ARMOR, findSkill, GEAR, HEROIC_ABILITIES, normalizeName, SKILLS, WEAPONS } from "./index";

const keyOf = (name: string) => findSkill(name)?.key;

test("a skill is found by its English or German name, whatever the case and surrounding space", () => {
  expect(["Sneaking", " sneaking ", "SNEAKING", "Heimlichkeit"].map(keyOf)).toEqual(["sneaking", "sneaking", "sneaking", "sneaking"]);
});

test('"&", "and" and "und" count as the same word, with or without spaces around "&"', () => {
  const names = ["Hunting and Fishing", "Hunting&Fishing", "Jagen und Fischen", "Jagen & Fischen", "Jagen&Fischen"];

  expect(names.map(keyOf)).toEqual(names.map(() => "hunting-and-fishing"));
});

test("a name is compared after Unicode compatibility folding and with inner whitespace collapsed", () => {
  expect(["\uFB01ngerfertigkeit", "Spot \t Hidden", "Ｂｏｗｓ"].map(keyOf)).toEqual(["sleight-of-hand", "spot-hidden", "bows"]);
});

test("a part of a name, an empty name and the names of object properties find nothing", () => {
  expect(["Sneak", "", "  ", "__proto__", "constructor", "toString"].map(findSkill)).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});

test("umlauts are not folded, so a misspelt German name is unknown", () => {
  expect([keyOf("Bögen"), keyOf("Bogen")]).toEqual(["bows", undefined]);
});

test('"und" at the start of, inside or at the end of a longer word is left alone', () => {
  expect(normalizeName("Undank Fundus und Mund")).toBe("undank fundus and mund");
});

// Everyday words that only one of the two languages has ("die", "in", "an" and "so" are in both).
const EVERYDAY_WORDS: Record<Language, RegExp> = {
  en: /^(a|and|are|as|at|by|can|do|for|from|has|is|it|no|not|of|on|or|than|that|the|them|they|this|to|when|with|you|your)$/,
  de: /^(aus|auf|bei|das|dein|deine|deinen|deiner|dem|den|der|des|dich|dir|du|ein|eine|einem|einen|einer|es|für|ist|kein|keine|mit|nicht|oder|sich|und|von|wenn|wie|zu|zum)$/,
};

const everydayWords = (text: string, language: Language) =>
  (text.toLowerCase().match(/\p{L}+/gu) ?? []).filter((word) => EVERYDAY_WORDS[language].test(word)).length;

/** Whether the other language outweighs; a short text may hold no listed word at all, which says nothing. */
const readsAsTheOther = (text: string, language: Language) =>
  everydayWords(text, language === "en" ? "de" : "en") > everydayWords(text, language);

test("no short text reads as the other language than the one it is filed under", () => {
  const entries = [...SKILLS, ...HEROIC_ABILITIES, ...WEAPONS, ...ARMOR, ...GEAR];
  const misfiled = entries.flatMap(({ key, text }) =>
    LANGUAGES.filter((language) => readsAsTheOther(text[language], language)).map((language) => `${key} ${language}`),
  );

  expect(misfiled).toEqual([]);
});

test("the language check catches a text in the other language and lets a short one without everyday words pass", () => {
  expect(readsAsTheOther("Wirf ihn auf den Tisch.", "en")).toBe(true);
  expect(readsAsTheOther("Throw it on the table.", "de")).toBe(true);
  expect(readsAsTheOther("Roll again after any failed parry.", "en")).toBe(false);
  expect(readsAsTheOther("Nach jeder misslungenen Parade noch einmal würfeln.", "de")).toBe(false);
});

test("the content folder imports types only from outside itself, so it carries no runtime code from the plugin", async () => {
  const folder = `${import.meta.dir}/`;
  const sources = readdirSync(folder).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
  expect(sources).toContain("index.ts");
  expect(sources).toContain("skills.ts");

  for (const name of sources) {
    const source = await Bun.file(`${folder}${name}`).text();
    const imports = [
      ...source.matchAll(/\b(?:import|export)\s*(type\s)?[^"';]*?\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']|\brequire\s*\(\s*["']([^"']+)["']/g),
    ];
    const runtimeFromOutside = imports
      .filter((match) => match[1] === undefined)
      .map((match) => match[2] ?? match[3] ?? match[4])
      .filter((specifier) => !/^\.\/[\w-]+$/.test(specifier!));
    expect({ name, runtimeFromOutside }).toEqual({ name, runtimeFromOutside: [] });
  }
});
