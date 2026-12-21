import { expect, test } from "bun:test";
import { LANGUAGES } from "../texts";
import { normalizeName, SKILLS } from "./index";

const sentenceEnds = (text: string) => text.match(/[.!?](\s|$)/g)?.length ?? 0;

test("the catalog holds the 30 skills with the German chapter's names, attributes and printed pages", () => {
  const rows = SKILLS.map((skill) => `${skill.key} ${skill.group} ${skill.attribute} ${skill.page} ${skill.name.de} / ${skill.name.en}`);

  expect(rows).toEqual([
    "acrobatics core AGL 33 Akrobatik / Acrobatics",
    "awareness core INT 35 Wahrnehmung / Awareness",
    "axes weapon STR 35 Äxte / Axes",
    "bartering core CHA 34 Feilschen / Bartering",
    "beast-lore core INT 33 Bestienkunde / Beast Lore",
    "bluffing core CHA 34 Täuschen / Bluffing",
    "bows weapon AGL 35 Bögen / Bows",
    "brawling weapon STR 35 Prügelei / Brawling",
    "bushcraft core INT 35 Wildnisleben / Bushcraft",
    "crafting core STR 34 Handwerk / Crafting",
    "crossbows weapon AGL 35 Armbrüste / Crossbows",
    "evade core AGL 33 Ausweichen / Evade",
    "hammers weapon STR 35 Hämmer / Hammers",
    "healing core INT 34 Heilkunde / Healing",
    "hunting-and-fishing core AGL 34 Jagen & Fischen / Hunting & Fishing",
    "knives weapon AGL 35 Messer / Knives",
    "languages core INT 34 Fremdsprachen / Languages",
    "myths-and-legends core INT 34 Mythen & Legenden / Myths & Legends",
    "performance core CHA 33 Darbietung / Performance",
    "persuasion core CHA 34 Überzeugen / Persuasion",
    "riding core AGL 34 Reiten / Riding",
    "seamanship core INT 34 Seefahrt / Seamanship",
    "sleight-of-hand core AGL 34 Fingerfertigkeit / Sleight of Hand",
    "slings weapon AGL 35 Schleudern / Slings",
    "sneaking core AGL 34 Heimlichkeit / Sneaking",
    "spears weapon STR 35 Speere / Spears",
    "spot-hidden core INT 33 Entdecken / Spot Hidden",
    "staves weapon AGL 35 Stäbe / Staves",
    "swimming core AGL 34 Schwimmen / Swimming",
    "swords weapon STR 35 Schwerter / Swords",
  ]);
  expect(SKILLS.filter((skill) => skill.group === "core").length).toBe(20);
  expect(SKILLS.filter((skill) => skill.group === "weapon").length).toBe(10);
});

test("every weapon skill says whether it is for melee: seven are, bows, crossbows and slings are not", () => {
  const weapons = SKILLS.filter((skill) => skill.group === "weapon");

  expect(weapons.map((skill) => [skill.key, skill.melee])).toEqual([
    ["axes", true],
    ["bows", false],
    ["brawling", true],
    ["crossbows", false],
    ["hammers", true],
    ["knives", true],
    ["slings", false],
    ["spears", true],
    ["staves", true],
    ["swords", true],
  ]);
});

test("keys are unique kebab-case and in ascending order", () => {
  const keys = SKILLS.map((skill) => skill.key);

  expect(keys.filter((key) => !/^[a-z]+(-[a-z]+)*$/.test(key))).toEqual([]);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys).toEqual([...keys].sort());
});

test("every skill has a name and a short text of one or two sentences and at most 220 characters in each language", () => {
  expect(LANGUAGES.length).toBe(2);
  for (const skill of SKILLS) {
    for (const language of LANGUAGES) {
      const text = skill.text[language];
      expect({
        key: skill.key,
        language,
        named: skill.name[language].trim() !== "",
        short: text.length <= 220,
        oneOrTwoSentences: [1, 2].includes(sentenceEnds(text)),
      }).toEqual({ key: skill.key, language, named: true, short: true, oneOrTwoSentences: true });
    }
  }
});

test("the sentence counter counts an end before a space or at the end, not a point inside a number", () => {
  expect(sentenceEnds("One. Two! Three?")).toBe(3);
  expect(sentenceEnds("A 2.5 value, one sentence.")).toBe(1);
});

test("no normalised name, in either language, belongs to two skills", () => {
  const keysByName = new Map<string, Set<string>>();
  for (const skill of SKILLS) {
    for (const name of Object.values(skill.name)) {
      const normalised = normalizeName(name);
      keysByName.set(normalised, (keysByName.get(normalised) ?? new Set()).add(skill.key));
    }
  }

  expect([...keysByName].filter(([, keys]) => keys.size > 1).map(([name]) => name)).toEqual([]);
});
