import { expect, test } from "bun:test";
import { sampleCharacter } from "../client/sample-character";
import type { DamageBonus, Weapon } from "../contract";
import { roll } from "./dice";
import { damageNotation, shownNotation, weaponDamage } from "./damage";

test.each<[string, DamageBonus, string]>([
  ["2W8", "none", "2d8"],
  ["2W8", "d4", "2d8+d4"],
  ["w6", "d6", "d6+d6"],
  ["2d8+1", "none", "2d8+1"],
  ["2d8+1", "d4", "2d8+1+d4"],
  ["D8", "none", "d8"],
  ["D8", "d6", "d8+d6"],
  [" 1 W 10 ", "none", "1d10"],
  [" 1 W 10 ", "d4", "1d10+d4"],
])("the damage %p with the bonus %p is the roll %p, which the dice take", (damage, bonus, notation) => {
  expect(damageNotation(damage, bonus)).toBe(notation);
  expect(roll(notation, () => 2).notation).toBe(notation);
});

test.each(["2W6+SB", "7", "", "  ", "W1", "W", "2W6 W6", "zwei", "101W6"])("the damage %p is no roll, with a bonus or without", (damage) => {
  expect([damageNotation(damage, "none"), damageNotation(damage, "d4")]).toEqual([undefined, undefined]);
});

test("100 dice are a roll only while no bonus adds one more than a roll may have", () => {
  expect([damageNotation("100W6", "none"), damageNotation("100W6", "d4")]).toEqual(["100d6", undefined]);
});

const weapon = (name: string, features = ""): Weapon => ({ name, grip: "1h", range: "2", damage: "2W8", durability: 9, features });
const strong = sampleCharacter({ damageBonus: { STR: "d6", AGL: "d4" } });

test.each([
  ["Breitschwert", undefined, "2d8+d6"],
  ["Broadsword", undefined, "2d8+d6"],
  ["Langbogen", undefined, "2d8+d4"],
  ["Sling", undefined, "2d8+d4"],
  ["Dolch", undefined, "2d8+d4"],
  ["Stab", undefined, "2d8+d4"],
  ["Schild", undefined, "2d8+d6"],
  ["Schwere Armbrust", undefined, "2d8"],
  ["Hand Crossbow", undefined, "2d8"],
  ["Familienklinge", undefined, "2d8"],
  ["Familienklinge", "swords", "2d8+d6"],
  ["Familienklinge", "bows", "2d8+d4"],
  ["Familienklinge", "nothing", "2d8"],
  ["Breitschwert", "bows", "2d8+d6"],
] as const)("%s with the picked skill %p rolls %p: the bonus of the attribute its skill is based on", (name, picked, notation) => {
  expect(weaponDamage(strong, weapon(name), picked)).toBe(notation);
});

test("a character without a bonus for that attribute rolls the weapon alone", () => {
  const { damageBonus } = sampleCharacter({ damageBonus: { STR: "none", AGL: "d4" } });
  expect([weaponDamage({ damageBonus }, weapon("Broadsword")), weaponDamage({ damageBonus }, weapon("Longbow"))]).toEqual(["2d8", "2d8+d4"]);
});

test("notation shows in the reader's language with spaces around each sign", () => {
  expect((["en", "de"] as const).map((language) => ["2d8+d4", "d6", "2d8-1+d4", "-2d8"].map((notation) => shownNotation(notation, language)))).toEqual([
    ["2d8 + d4", "d6", "2d8 - 1 + d4", "-2d8"],
    ["2W8 + W4", "W6", "2W8 - 1 + W4", "-2W8"],
  ]);
});
