import { expect, test } from "bun:test";
import { ATTRIBUTE_CONDITION, ATTRIBUTE_KEYS, CONDITION_ATTRIBUTE, isNoPush, isPartyGmOnly, PARTY_GM_ONLY, ROLL_NO_PUSH } from "./contract";
import { TEXTS } from "./texts";

const GERMAN_NO_PUSH = `ROLL_NO_PUSH: ${TEXTS.de.server.roll.noPush}`;
const GERMAN_GM_ONLY = TEXTS.de.server.characters.partyGmOnly;

test("each attribute has exactly one condition, the one bound to it", () => {
  expect(ATTRIBUTE_CONDITION).toEqual({ STR: "exhausted", CON: "sickly", AGL: "dazed", INT: "angry", WIL: "scared", CHA: "disheartened" });
  expect(ATTRIBUTE_KEYS.map((key) => CONDITION_ATTRIBUTE[ATTRIBUTE_CONDITION[key]])).toEqual([...ATTRIBUTE_KEYS]);
  expect(Object.keys(CONDITION_ATTRIBUTE).length).toBe(ATTRIBUTE_KEYS.length);
});

test("a refusal is recognised by its whole text in each language", () => {
  expect([ROLL_NO_PUSH, GERMAN_NO_PUSH].map(isNoPush)).toEqual([true, true]);
  expect([PARTY_GM_ONLY, GERMAN_GM_ONLY].map(isPartyGmOnly)).toEqual([true, true]);
});

test.each([`${ROLL_NO_PUSH} More.`, `${GERMAN_NO_PUSH} Mehr.`, "ROLL_NO_PUSH: Another sentence.", "ROLL_NO_PUSH: ", `x${ROLL_NO_PUSH}`, "", undefined])(
  "%p is no ROLL_NO_PUSH: text after it, the code alone or text before it do not count",
  (text) => {
    expect(isNoPush(text)).toBe(false);
  },
);

test.each([`${PARTY_GM_ONLY} More.`, `${GERMAN_GM_ONLY} Mehr.`, `x${PARTY_GM_ONLY}`, "", undefined])(
  "%p is no PARTY_GM_ONLY: text after or before it does not count",
  (text) => {
    expect(isPartyGmOnly(text)).toBe(false);
  },
);
