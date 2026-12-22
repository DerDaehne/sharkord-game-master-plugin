import { expect, test } from "bun:test";
import { LANGUAGES } from "../texts";
import { ARMOR, findArmor, findWeapon, GEAR, normalizeName, SKILLS, WEAPONS, type Price } from "./index";

const CATALOGS = { ARMOR, GEAR, WEAPONS };

const sentenceEnds = (text: string) => text.match(/[.!?](\s|$)/g)?.length ?? 0;
const coins = (price: Price | null) => (price ? Object.entries(price).map(([coin, count]) => `${count} ${coin}`).join(" + ") : "no price");

/** The counts alone, so that a price made only of "per potency" or "or more" has none. */
const coinCounts = ({ gold, silver, copper }: Price) => [gold, silver, copper].filter((count) => count !== undefined);

test("the armor catalog holds the German chapter's 4 suits of armor and 2 helmets with their prices and printed page", () => {
  const rows = ARMOR.map((entry) => `${entry.key} ${entry.slot} ${entry.page}, ${coins(entry.price)}: ${entry.name.de} / ${entry.name.en}`);

  expect(rows).toEqual([
    "chainmail armor 73, 50 gold: Kettenpanzer / Chainmail",
    "great-helm helmet 73, 100 gold: Topfhelm / Great Helm",
    "leather armor 73, 2 gold: Lederrüstung / Leather",
    "open-helmet helmet 73, 12 gold: Offener Helm / Open Helmet",
    "plate-armor armor 73, 500 gold: Plattenharnisch / Plate Armor",
    "studded-leather armor 73, 10 gold: Beschlagenes Leder / Studded Leather",
  ]);
});

test("the weapon catalog holds the German chapter's 29 melee and 6 ranged weapons with skill, strength requirement, price and printed page", () => {
  const rows = WEAPONS.map(
    (weapon) => `${weapon.key} ${weapon.skill ?? "any-str-melee"} STR ${weapon.str ?? "none"} ${weapon.page}, ${coins(weapon.price)}: ${weapon.name.de} / ${weapon.name.en}`,
  );

  expect(rows).toEqual([
    "battleaxe axes STR 13 74, 10 gold: Streitaxt / Battleaxe",
    "broadsword swords STR 10 74, 12 gold: Breitschwert / Broadsword",
    "dagger knives STR none 74, 1 gold: Dolch / Dagger",
    "flail hammers STR 13 74, 16 gold: Kriegsflegel / Flail",
    "greatsword swords STR 16 74, 50 gold: Großschwert / Greatsword",
    "halberd spears STR 13 74, 20 gold: Hellebarde / Halberd",
    "hand-crossbow crossbows STR 7 75, 90 gold: Handarmbrust / Hand Crossbow",
    "handaxe axes STR 7 74, 2 gold: Beil / Handaxe",
    "heavy-blunt-object hammers STR 16 74, no price: Stumpfer Gegenstand, schwer / Heavy Blunt Object",
    "heavy-crossbow crossbows STR 13 75, 200 gold: Schwere Armbrust / Heavy Crossbow",
    "heavy-warhammer hammers STR 16 74, 20 gold: Streithammer, schwer / Heavy Warhammer",
    "knife knives STR none 74, 5 silver: Messer / Knife",
    "lance spears STR 13 74, 12 gold: Lanze / Lance",
    "large-shield any-str-melee STR 13 74, 12 gold: Großschild / Large Shield",
    "large-wooden-club hammers STR 16 74, 2 silver: Holzknüppel, groß / Large Wooden Club",
    "light-blunt-object hammers STR none 74, no price: Stumpfer Gegenstand, leicht / Light Blunt Object",
    "light-crossbow crossbows STR 7 75, 75 gold: Leichte Armbrust / Light Crossbow",
    "light-warhammer hammers STR 10 74, 10 gold: Streithammer, leicht / Light Warhammer",
    "long-spear spears STR 10 74, 1 gold: Langspeer / Long Spear",
    "longbow bows STR 13 75, 50 gold: Langbogen / Longbow",
    "longsword swords STR 13 74, 25 gold: Langschwert / Longsword",
    "mace hammers STR 7 74, 8 gold: Streitkolben / Mace",
    "morningstar hammers STR 13 74, 14 gold: Morgenstern / Morningstar",
    "parrying-dagger knives STR none 74, 2 gold: Parierdolch / Parrying Dagger",
    "scimitar swords STR 10 74, 10 gold: Krummsäbel / Scimitar",
    "shield any-str-melee STR 7 74, 4 gold: Schild / Shield",
    "short-bow bows STR 7 75, 25 gold: Kurzbogen / Short Bow",
    "short-spear spears STR 7 74, 5 silver: Kurzspeer / Short Spear",
    "short-sword swords STR 7 74, 8 gold: Kurzschwert / Short Sword",
    "sling slings STR none 75, 1 silver: Schleuder / Sling",
    "small-wooden-club hammers STR 7 74, 1 silver: Holzknüppel, klein / Small Wooden Club",
    "staff staves STR 7 74, 2 silver: Stab / Staff",
    "trident spears STR 10 74, 5 gold: Dreizack / Trident",
    "two-handed-axe axes STR 16 74, 25 gold: Zweihandaxt / Two-Handed Axe",
    "unarmed brawling STR none 74, no price: Waffenlos / Unarmed",
  ]);
  expect(WEAPONS.filter((weapon) => weapon.page === 74).length).toBe(29);
  expect(WEAPONS.filter((weapon) => weapon.page === 75).length).toBe(6);
});

test("exactly the two shields have no skill of their own, and every other weapon names a weapon skill of the skill catalog", () => {
  const weaponSkills = SKILLS.filter((skill) => skill.group === "weapon").map((skill) => skill.key);

  expect(WEAPONS.filter((weapon) => weapon.skill === null).map((weapon) => weapon.key)).toEqual(["large-shield", "shield"]);
  expect(WEAPONS.filter((weapon) => weapon.skill !== null && !weaponSkills.includes(weapon.skill)).map((weapon) => weapon.key)).toEqual([]);
});

test("a weapon is found by its English or German name, whatever the case and surrounding space, and leads to its skill", () => {
  const skillOf = (name: string) => findWeapon(name)?.skill;

  expect([" longbow ", "LANGBOGEN", "Handaxe", "beil", "Unarmed", "Waffenlos"].map(skillOf)).toEqual([
    "bows",
    "bows",
    "axes",
    "axes",
    "brawling",
    "brawling",
  ]);
  expect(findWeapon("Streithammer,  leicht")?.key).toBe("light-warhammer");
});

test("a part of a weapon name, an armor name, an empty name and the names of object properties are no weapon", () => {
  const names = ["Streithammer", "Chainmail", "", "__proto__", "constructor"];

  expect(names.filter((name) => findWeapon(name) !== undefined)).toEqual([]);
});

test("a suit of armor and a helmet are found by their English or German name, whatever the case and surrounding space", () => {
  expect([" chainmail", "KETTENPANZER"].map((name) => findArmor("armor", name)?.key)).toEqual(["chainmail", "chainmail"]);
  expect(["open helmet", "Offener  Helm"].map((name) => findArmor("helmet", name)?.key)).toEqual(["open-helmet", "open-helmet"]);
});

test("the armor place finds no helmet and the helmet place no suit of armor", () => {
  for (const entry of ARMOR) {
    const otherSlot = entry.slot === "armor" ? "helmet" : "armor";
    for (const name of Object.values(entry.name)) {
      expect([name, findArmor(entry.slot, name)?.key, findArmor(otherSlot, name)?.key]).toEqual([name, entry.key, undefined]);
    }
  }
});

test("an unknown armor name, an empty one and the names of object properties find nothing", () => {
  const names = ["Bathrobe", "", "__proto__", "constructor"];

  expect(names.filter((name) => findArmor("armor", name) !== undefined || findArmor("helmet", name) !== undefined)).toEqual([]);
});

for (const [catalog, entries] of Object.entries(CATALOGS)) {
  test(`${catalog}: keys are unique kebab-case and in ascending order`, () => {
    const keys = entries.map((entry) => entry.key);

    expect(keys.filter((key) => !/^[a-z]+(-[a-z]+)*$/.test(key))).toEqual([]);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual([...keys].sort());
  });

  test(`${catalog}: every entry has a name and a short text of one or two sentences and at most 220 characters in each language`, () => {
    expect(LANGUAGES.length).toBe(2);
    const broken = entries.flatMap((entry) =>
      LANGUAGES.filter((language) => {
        const text = entry.text[language];
        return entry.name[language].trim() === "" || text.length > 220 || ![1, 2].includes(sentenceEnds(text));
      }).map((language) => `${entry.key} ${language}`),
    );
    expect(broken).toEqual([]);
  });

  test(`${catalog}: no normalised name, in either language, belongs to two entries`, () => {
    const owners = entries.flatMap((entry) => [...new Set(Object.values(entry.name).map(normalizeName))]);

    expect(owners.filter((name, index) => owners.indexOf(name) !== index)).toEqual([]);
  });

  test(`${catalog}: every price names at least one coin and only whole positive counts`, () => {
    const prices = entries.flatMap((entry) => (entry.price ? [{ key: entry.key, counts: coinCounts(entry.price) }] : []));

    expect(prices.length).toBeGreaterThan(0);
    expect(prices.filter(({ counts }) => counts.length === 0 || counts.some((count) => !Number.isInteger(count) || count < 1))).toEqual([]);
  });
}
