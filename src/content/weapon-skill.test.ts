import { expect, test } from "bun:test";
import type { Skill } from "../contract";
import { attackRequirement, bestFittingIndex, damageAttribute, WEAPONS } from "./index";

const skill = (name: string, value: number): Skill => ({ name, attribute: "INT", value, trained: false, advancement: false });
/** where the skill an attack is rolled on stands on the sheet */
const attackIndex = (skills: Skill[], weapon: string, picked?: string) => {
  const requirement = attackRequirement({ name: weapon }, picked);
  return requirement && bestFittingIndex(skills, requirement);
};

const mixed = [skill("Sneaking", 18), skill("Schwerter", 9), skill("Bows", 12), skill(" swords ", 14), skill("Messer", 17), skill("Äxte", 11), skill("Swords", 14)];

test.each([
  ["a German weapon", "Breitschwert", undefined, 3],
  ["an English one", "Broadsword", undefined, 3],
  ["another skill in the other language", "Langbogen", undefined, 2],
  ["a skill with a German name", "Dagger", undefined, 4],
  ["a shield: the best STR melee skill, not the better knives", "Schild", undefined, 3],
  ["a skill the sheet does not have", "Schwere Armbrust", undefined, undefined],
  ["an own weapon without a choice", "Familienklinge", undefined, undefined],
  ["an own weapon with one", "Familienklinge", "axes", 5],
  ["an own weapon whose skill left the sheet", "Familienklinge", "slings", undefined],
  ["a choice for a weapon the catalog knows", "Broadsword", "axes", 3],
  ["a weapon without a name", " ", undefined, undefined],
])("an attack with %s (%s, picked %p) is rolled on the skill at %p", (_what, weapon, picked, index) => {
  expect(attackIndex(mixed, weapon, picked)).toBe(index);
});

test("a shield without any STR melee skill on the sheet has no attack", () => {
  expect(attackIndex([skill("Knives", 17), skill("Bows", 12)], "Shield")).toBeUndefined();
});

test("exactly the three crossbows never get a damage bonus, by either name", () => {
  const without = WEAPONS.filter(({ name }) => Object.values(name).every((own) => damageAttribute({ name: own, features: "" }) === undefined));
  expect(without.map(({ key }) => key)).toEqual(["hand-crossbow", "heavy-crossbow", "light-crossbow"]);
});

test.each(["Kein Schadensbonus", "Spannhaken, kein  Schadensbonus, laut", "OHNE SCHADENSBONUS", "No damage bonus", "loud; without damage bonus"])(
  "the feature %p takes the bonus from an own weapon and from one the catalog knows",
  (features) => {
    expect([damageAttribute({ name: "Repetierer", features }, "bows"), damageAttribute({ name: "Longbow", features })]).toEqual([undefined, undefined]);
  },
);

test.each(["", "Schadensbonus", "damage bonus", "Casino damage bonus", "Kein Licht, Schadensbonus"])("the feature %p leaves the bonus", (features) => {
  expect(damageAttribute({ name: "Repetierer", features }, "bows")).toBe("AGL");
});
