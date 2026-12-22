import "../test-dom";
import { expect, test } from "bun:test";
import { de } from "../../texts/de";
import { en } from "../../texts/en";

const { inPlayersWords } = await import("./parts");

test.each([
  ["hp.current", "HP", "TP"],
  ["wp", "WP", "WP"],
  ["conditions.angry", "Conditions", "Zustände"],
  ["deathRolls.failures", "Death rolls", "Todeswürfe"],
  ["coins.gold", "Coins", "Münzen"],
  ["gear", "Gear", "Gepäck"],
  ["gear[3].name", "Gear", "Gepäck"],
  ["notes", "Notes", "Notizen"],
])("a refusal of %s names the field as the sheet does, in English and German", (path, english, german) => {
  expect([inPlayersWords(`${path}: Why: so.`, en), inPlayersWords(`${path}: Why: so.`, de)]).toEqual([`${english}: Why: so.`, `${german}: Why: so.`]);
});

test("a refusal without a field stays as it is", () => {
  expect(["No such character. Reload the list.", "Error: gear: no."].map((message) => inPlayersWords(message, en))).toEqual(["No such character. Reload the list.", "Error: gear: no."]);
});
