import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { findSkill, normalizeName } from "./index";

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
