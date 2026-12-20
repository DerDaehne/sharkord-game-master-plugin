import { expect, test } from "bun:test";
import {
  DiceNotationError,
  MAX_DICE,
  MAX_MODIFIER,
  MAX_NOTATION_LENGTH,
  MAX_SIDES,
  MIN_SIDES,
  parseNotation,
  roll,
  ROLL_HELP,
  type RollDie,
} from "./dice";

/** A die that returns the given faces in order and records the sides it was asked for. */
function fixedDie(...faces: number[]) {
  const sides: number[] = [];
  const die: RollDie = (dieSides) => {
    sides.push(dieSides);
    const face = faces.shift();
    if (face === undefined) throw new Error("the test die ran out of faces");
    return face;
  };
  return { die, sides };
}

function rejection(notation: string): string {
  try {
    parseNotation(notation);
  } catch (error) {
    expect(error).toBeInstanceOf(DiceNotationError);
    return (error as Error).message;
  }
  throw new Error(`${notation} was accepted`);
}

test("the limits are the named constants the rules state", () => {
  expect([MAX_DICE, MIN_SIDES, MAX_SIDES, MAX_MODIFIER, MAX_NOTATION_LENGTH]).toEqual([100, 2, 1000, 1000, 100]);
});

test("d20, 2d6+1 and 3d6-2+1d4 parse into their terms", () => {
  expect(parseNotation("d20").terms).toEqual([{ kind: "dice", sign: 1, count: 1, sides: 20 }]);
  expect(parseNotation("2d6+1").terms).toEqual([
    { kind: "dice", sign: 1, count: 2, sides: 6 },
    { kind: "modifier", value: 1 },
  ]);
  expect(parseNotation("3d6-2+1d4").terms).toEqual([
    { kind: "dice", sign: 1, count: 3, sides: 6 },
    { kind: "modifier", value: -2 },
    { kind: "dice", sign: 1, count: 1, sides: 4 },
  ]);
});

test("whitespace and upper case are normalised away", () => {
  expect(parseNotation(" 2D6 + 1 ").notation).toBe("2d6+1");
});

test("0d6, d0 and 1000d6 are rejected with a help line naming the broken limit", () => {
  expect(rejection("0d6")).toBe(`Cannot roll 0d6: a term needs at least 1 die. ${ROLL_HELP}`);
  expect(rejection("d0")).toBe(`Cannot roll d0: dice have ${MIN_SIDES} to ${MAX_SIDES} sides. ${ROLL_HELP}`);
  expect(rejection("1000d6")).toBe(`Cannot roll 1000d6: that is more than ${MAX_DICE} dice. ${ROLL_HELP}`);
  expect(ROLL_HELP).toBe("Example for the field term: 2d6+1 (at most 100 dice, d2 to d1000, modifiers up to 1000)");
});

test("each limit itself is accepted and one past it is rejected", () => {
  expect(() => parseNotation(`${MAX_DICE}d6`)).not.toThrow();
  expect(rejection(`${MAX_DICE + 1}d6`)).toContain(`more than ${MAX_DICE} dice`);
  expect(rejection(`${MAX_DICE / 2}d6+${MAX_DICE / 2 + 1}d4`)).toContain(`more than ${MAX_DICE} dice`);

  expect(() => parseNotation(`d${MAX_SIDES}`)).not.toThrow();
  expect(() => parseNotation(`d${MIN_SIDES}`)).not.toThrow();
  expect(rejection(`d${MAX_SIDES + 1}`)).toContain("sides");
  expect(rejection(`d${MIN_SIDES - 1}`)).toContain("sides");

  expect(() => parseNotation(`d6+${MAX_MODIFIER}`)).not.toThrow();
  expect(() => parseNotation(`d6-${MAX_MODIFIER}`)).not.toThrow();
  expect(rejection(`d6+${MAX_MODIFIER + 1}`)).toContain(`modifier is above ${MAX_MODIFIER}`);
  expect(rejection(`d6-${MAX_MODIFIER + 1}`)).toContain(`modifier is above ${MAX_MODIFIER}`);

  const longest = "d6" + "+1".repeat((MAX_NOTATION_LENGTH - 2) / 2);
  expect(longest).toHaveLength(MAX_NOTATION_LENGTH);
  expect(() => parseNotation(longest)).not.toThrow();
  expect(rejection(`${longest}0`)).toContain(`longer than ${MAX_NOTATION_LENGTH} characters`);
});

test("text that is not dice notation is rejected with the help line", () => {
  for (const notation of ["", "  ", "abc", "2d", "d", "2d6+", "1d6d6", "2d6x", "2d6++1", "20"]) {
    expect(rejection(notation)).toEndWith(ROLL_HELP);
  }
  expect(rejection("20")).toContain("there are no dice in it");
});

test("2d6+1 with rolls 3 and 4 totals 8", () => {
  const { die, sides } = fixedDie(3, 4);

  const result = roll("2d6+1", die);

  expect(sides).toEqual([6, 6]);
  expect(result).toEqual({
    notation: "2d6+1",
    terms: [
      { kind: "dice", sign: 1, count: 2, sides: 6, rolls: [3, 4] },
      { kind: "modifier", value: 1 },
    ],
    total: 8,
  });
});

test("3d6-2+1d4 subtracts the modifier and rolls each term with its own sides", () => {
  const { die, sides } = fixedDie(2, 5, 1, 3);

  const result = roll("3d6-2+1d4", die);

  expect(sides).toEqual([6, 6, 6, 4]);
  expect(result.terms).toEqual([
    { kind: "dice", sign: 1, count: 3, sides: 6, rolls: [2, 5, 1] },
    { kind: "modifier", value: -2 },
    { kind: "dice", sign: 1, count: 1, sides: 4, rolls: [3] },
  ]);
  expect(result.total).toBe(2 + 5 + 1 - 2 + 3);
});

test("a subtracted dice term counts against the total", () => {
  const { die } = fixedDie(10, 3);

  expect(roll("d20-1d4", die).total).toBe(7);
});

test("the dice core imports only the texts, which import nothing from outside, so nothing from Sharkord", async () => {
  const source = await Bun.file(new URL("./dice.ts", import.meta.url)).text();
  const specifiers = [...source.matchAll(/\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g)].map((match) => match[1] ?? match[2]);

  expect(specifiers).toEqual(["../texts"]);
});
