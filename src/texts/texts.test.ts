import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { flatTexts, SAME_IN_BOTH, VALUE } from "../client/text-sweep";
import { de } from "./de";
import { en } from "./en";
import { effectiveLanguage, isLanguage, LANGUAGES, TEXTS } from "./index";

test("German has exactly the English keys, each a non-empty text with values in the same places", () => {
  const english = flatTexts(en);
  const german = flatTexts(de);

  expect(Object.keys(english).length).toBeGreaterThan(150);
  expect(Object.keys(german).sort()).toEqual(Object.keys(english).sort());
  for (const [path, text] of Object.entries(german)) {
    const valueCount = (value: string) => value.split(VALUE).length - 1;
    expect({ path, empty: text.replaceAll(VALUE, "").trim() === "", values: valueCount(text) }).toEqual({
      path,
      empty: false,
      values: valueCount(english[path]!),
    });
  }
});

test("no German text is the English one, except the words both languages share", () => {
  const english = flatTexts(en);
  const same = Object.entries(flatTexts(de))
    .filter(([path, text]) => text === english[path])
    .map(([, text]) => text);

  expect([...new Set(same)].sort()).toEqual([...SAME_IN_BOTH].sort());
});

test("the texts of a language are reached only through its own key", () => {
  expect(Object.keys(TEXTS)).toEqual([...LANGUAGES]);
  expect(TEXTS.en === en && TEXTS.de === de).toBe(true);
});

test("the texts folder imports only from itself, so the server can use it without the client", async () => {
  const folder = import.meta.dir;
  const sources = readdirSync(folder).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
  expect(sources.sort()).toEqual(["de.ts", "en.ts", "index.ts"]);

  for (const name of sources) {
    const source = await Bun.file(join(folder, name)).text();
    const specifiers = [...source.matchAll(/\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g)].map((match) => match[1] ?? match[2]);
    expect({ name, outside: specifiers.filter((specifier) => !/^\.\/[\w-]+$/.test(specifier!)) }).toEqual({ name, outside: [] });
  }
});

test("a stored choice wins over the browser in both directions", () => {
  expect(effectiveLanguage("de", ["en-US", "en"])).toBe("de");
  expect(effectiveLanguage("en", ["de-DE", "de"])).toBe("en");
});

test.each([
  [["de-DE", "de"], "de"],
  [["fr-FR", "de"], "de"],
  [["fr-FR", "en"], "en"],
  [["fr"], "en"],
  [["en-GB", "de-AT"], "en"],
  [[], "en"],
] as const)("without a choice the browser languages %p give %s", (browser, expected) => {
  expect(effectiveLanguage(undefined, browser)).toBe(expected);
});

test.each([["fr"], [5], ["__proto__"], ["toString"], ["constructor"], [["de"]], [null], [{ language: "de" }], ["DE"], [""]])(
  "a stored %p counts as no choice, so the browser's German holds",
  (stored) => {
    expect(isLanguage(stored)).toBe(false);
    expect(effectiveLanguage(stored, ["de-DE"])).toBe("de");
  },
);

test("every language counts as a choice", () => {
  expect(LANGUAGES.map((language) => isLanguage(language))).toEqual([true, true]);
});
