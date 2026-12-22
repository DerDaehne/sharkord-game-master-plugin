import { expect, test } from "bun:test";
import { newCharacter } from "../server/character-schema";
import type { Character } from "../contract";
import { TEXTS } from "../texts";
import { gainsText, restDice, takeRest, type RestRequest } from "./rest";

const worn: Character = {
  ...newCharacter("7:00000000-0000-4000-8000-000000000001", 7),
  hp: { current: 3, max: 14 },
  wp: { current: 2, max: 11 },
  conditions: { exhausted: true, sickly: false, dazed: false, angry: false, scared: true, disheartened: false },
};

/** Rests the character on these faces; says also which dice fell. */
function restOn(request: RestRequest, faces: number[], character = worn) {
  const fallen: number[] = [];
  const { patch, gains } = takeRest(character, request, (sides) => (fallen.push(sides), faces.shift()!));
  return { patch, gains, fallen };
}

test("a round rest rolls one d6 for WP and nothing for HP or conditions, whatever condition is named", () => {
  expect(restOn({ rest: "round", condition: "scared", tended: true }, [4])).toEqual({
    patch: { wp: { current: 6 } },
    gains: { rest: "round", wp: 4, healed: [] },
    fallen: [6],
  });
});

test("a stretch rest rolls a d6 for HP, then a d6 for WP, and heals the named condition only", () => {
  expect(restOn({ rest: "stretch", condition: "scared" }, [5, 2])).toEqual({
    patch: { hp: { current: 8 }, wp: { current: 4 }, conditions: { scared: false } },
    gains: { rest: "stretch", hp: 5, wp: 2, healed: ["scared"] },
    fallen: [6, 6],
  });
});

test("a tended stretch rest rolls 2d6 for HP", () => {
  const { gains, fallen } = restOn({ rest: "stretch", tended: true }, [5, 4, 2]);
  expect([gains, fallen]).toEqual([{ rest: "stretch", hp: 9, wp: 2, healed: [] }, [6, 6, 6]]);
});

test.each([["sickly"], [undefined]] as const)("a stretch rest with the condition %p, which is not active, heals none", (condition) => {
  const { patch, gains } = restOn({ rest: "stretch", condition }, [1, 1]);
  expect([patch, gains.healed]).toEqual([{ hp: { current: 4 }, wp: { current: 3 } }, []]);
});

test("a shift rest rolls nothing, fills both pools and heals every active condition", () => {
  expect(restOn({ rest: "shift" }, [])).toEqual({
    patch: { hp: { current: 14 }, wp: { current: 11 }, conditions: { exhausted: false, scared: false } },
    gains: { rest: "shift", hp: 11, wp: 9, healed: ["exhausted", "scared"] },
    fallen: [],
  });
});

test("a rest never goes above the maximum and tells the points really gained", () => {
  const rested = { ...worn, hp: { current: 13, max: 14 }, wp: { current: 11, max: 11 } };
  const { patch, gains } = restOn({ rest: "stretch" }, [6, 6], rested);
  expect([patch, gains]).toEqual([{ hp: { current: 14 }, wp: { current: 11 } }, { rest: "stretch", hp: 1, wp: 0, healed: [] }]);
});

test("the dice shown are the dice rolled", () => {
  expect([restDice({ rest: "round" }), restDice({ rest: "stretch" }), restDice({ rest: "stretch", tended: true }), restDice({ rest: "shift", tended: true })]).toEqual([
    { wp: "d6" },
    { hp: "d6", wp: "d6" },
    { hp: "2d6", wp: "d6" },
    {},
  ]);
});

test("the gains read as one line in each language", () => {
  const gains = { rest: "shift", hp: 4, wp: 0, healed: ["exhausted", "scared"] } as const;
  expect([gainsText(TEXTS.en, { ...gains, healed: [...gains.healed] }), gainsText(TEXTS.de, { rest: "stretch", hp: 4, wp: 2, healed: ["scared"] }), gainsText(TEXTS.de, { rest: "round", wp: 3, healed: [] })]).toEqual([
    "+4 HP, +0 WP, no longer exhausted, scared",
    "+4 TP, +2 WP, nicht mehr verängstigt",
    "+3 WP",
  ]);
});
