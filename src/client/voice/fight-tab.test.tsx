import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { CharacterView } from "../../contract";
import { sampleCharacter } from "../sample-character";
import { sdk } from "../sdk-mock";
import { click, closeStage, openSheet, panel, resetStage, tab } from "./stage";

const sword = { name: "Broadsword", grip: "1h" as const, range: "2", damage: "2d6", durability: 15, features: "" };
const asta = sampleCharacter({ active: true });

beforeEach(resetStage);
afterEach(closeStage);

async function openFight(character: CharacterView) {
  await openSheet([character]);
  await click(tab("Fight"));
}
/** the text with a plain space for each one where no line ends */
const spaced = (text: string | null) => text!.replaceAll("\u00a0", " ");
const section = () => panel()!.querySelector("section")!;
const values = () => section().querySelector("h2")!.nextElementSibling!.textContent;
const weapons = () => Array.from(section().querySelectorAll("li"), (block) => Array.from(block.firstElementChild!.firstElementChild!.children, (line) => spaced(line.textContent)));
const buttonNames = () => Array.from(section().querySelectorAll("button"), (button) => button.getAttribute("aria-label"));

test("Fight shows movement, both damage bonuses, the ratings of armor and helmet and each weapon in saved order", async () => {
  await openFight({ ...asta, damageBonus: { STR: "d6", AGL: "none" }, helmet: { name: "Open helm", rating: 2 }, weapons: [asta.weapons[0]!, sword] });
  expect(values()).toBe("Movement 10Damage bonus STR +d6 · AGL —Armor 1Helmet 2");
  expect(weapons()).toEqual([
    ["Longbow", "Damage d12 · Range 100 · Durability 6 · Grip 2h"],
    ["Broadsword", "Damage 2d6 · Range 2 · Durability 15 · Grip 1h"],
  ]);
  expect(buttonNames()).toEqual(["Armor 1, Card: Leather vest", "Helmet 2, Card: Open helm", "Longbow: Damage d12", "Card: Longbow", "Broadsword: Damage 2d6 + d6", "Card: Broadsword"]);
});

test("without armor, helmet and weapons Fight shows dashes and points to the Dragonbane page", async () => {
  await openFight({ ...asta, armor: null, helmet: null, weapons: [] });
  expect(values()).toBe("Movement 10Damage bonus STR — · AGL +d4Armor —Helmet —");
  expect([section().textContent!.endsWith("No weapons yet. Add them on the Dragonbane page."), buttonNames()]).toEqual([true, []]);
});

test("a weapon with nothing but its grip and durability shows as unnamed with dashes", async () => {
  await openFight({ ...asta, weapons: [{ ...sword, name: " ", range: "", damage: " " }] });
  expect(weapons()).toEqual([["Unnamed entry", "Damage — · Range — · Durability 15 · Grip 1h"]]);
  expect(section().textContent).not.toContain("No weapons yet");
});

test("no line of a weapon ends between a label and its value, only after one", async () => {
  await openFight({ ...asta, weapons: [sword] });
  expect(section().querySelector("li")!.textContent).toContain("Damage\u00a02d6 · Range\u00a02 · Durability\u00a015 · Grip\u00a01h");
});

test("a character push changes the values, the ratings and the weapons shown", async () => {
  await openFight(asta);
  const character: CharacterView = { ...asta, movement: 8, damageBonus: { STR: "d4", AGL: "d6" }, armor: null, helmet: { name: "Great helm", rating: 2 }, weapons: [{ ...sword, durability: 9 }] };
  await act(async () => sdk.push({ type: "character", character, active: true }));
  expect(values()).toBe("Movement 8Damage bonus STR +d4 · AGL +d6Armor —Helmet 2");
  expect(weapons()).toEqual([["Broadsword", "Damage 2d6 · Range 2 · Durability 9 · Grip 1h"]]);
});
