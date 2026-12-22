import { expect, test } from "bun:test";
import type { CheckMode, DeathRolls } from "../contract";
import { CHECK_DIE_SIDES, combineModes, countDeathRoll, deathRollsDecided, MAX_CHECK_VALUE, MIN_CHECK_VALUE, rollCheck, type CheckOutcome } from "./check";
import type { RollDie } from "./dice";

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

const check = (value: number, mode: "boon" | "bane" | undefined, ...faces: number[]) => rollCheck(value, mode, fixedDie(...faces).die);

test("without a mode one d20 succeeds at or below the value and fails above it", () => {
  const { die, sides } = fixedDie(12);

  expect(rollCheck(12, undefined, die)).toEqual({ value: 12, mode: undefined, rolls: [12], keptIndex: 0, outcome: "success" });
  expect(sides).toEqual([CHECK_DIE_SIDES]);
  expect(check(12, undefined, 13).outcome).toBe("failure");
  expect(check(12, undefined, 2).outcome).toBe("success");
});

test("a boon keeps the lower of two d20 and a bane the higher, in either order", () => {
  const { die, sides } = fixedDie(15, 3);

  expect(rollCheck(12, "boon", die)).toEqual({ value: 12, mode: "boon", rolls: [15, 3], keptIndex: 1, outcome: "success" });
  expect(sides).toEqual([20, 20]);
  expect(check(12, "bane", 15, 3)).toEqual({ value: 12, mode: "bane", rolls: [15, 3], keptIndex: 0, outcome: "failure" });
  expect(check(12, "boon", 3, 15).keptIndex).toBe(0);
  expect(check(12, "bane", 3, 15).keptIndex).toBe(1);
});

test("a kept 1 is a dragon and succeeds even against the value 0", () => {
  expect(check(MIN_CHECK_VALUE, undefined, 1).outcome).toBe("dragon");
  expect(check(MIN_CHECK_VALUE, "boon", 20, 1)).toMatchObject({ keptIndex: 1, outcome: "dragon" });
  expect(check(MIN_CHECK_VALUE, undefined, 2).outcome).toBe("failure");
});

test("a kept 20 is a demon and fails even against the value 20", () => {
  expect(check(MAX_CHECK_VALUE, undefined, 20).outcome).toBe("demon");
  expect(check(MAX_CHECK_VALUE, "bane", 1, 20)).toMatchObject({ keptIndex: 1, outcome: "demon" });
  expect(check(MAX_CHECK_VALUE, undefined, 19).outcome).toBe("success");
});

test("a 1 or a 20 that is not kept decides nothing", () => {
  expect(check(12, "boon", 20, 5).outcome).toBe("success");
  expect(check(12, "bane", 1, 5).outcome).toBe("success");
});

test.each<["boon" | "bane", number[], number, CheckOutcome]>([
  ["bane", [15, 3, 7], 0, "failure"],
  ["boon", [15, 3, 7], 1, "success"],
  ["bane", [3, 15, 15], 1, "failure"],
  ["boon", [15, 3, 3], 1, "success"],
  ["boon", [15, 7, 1], 2, "dragon"],
  ["bane", [15, 7, 20], 2, "demon"],
])("with a %s, three dice %j keep the one at %i, the first of equal ones: %s", (mode, faces, keptIndex, outcome) => {
  const { die, sides } = fixedDie(...faces);
  expect(rollCheck(14, mode, die, 3)).toEqual({ value: 14, mode, rolls: faces, keptIndex, outcome });
  expect(sides).toEqual([20, 20, 20]);
});

test.each<[CheckMode | undefined, boolean, CheckMode | undefined, number]>([
  [undefined, false, undefined, 1],
  ["boon", false, "boon", 2],
  ["bane", false, "bane", 2],
  [undefined, true, "bane", 2],
  ["bane", true, "bane", 3],
  ["boon", true, undefined, 1],
])("a chosen %p with a condition's bane %p makes %p on %i dice", (chosen, conditionBane, mode, dice) => {
  expect(combineModes(chosen, conditionBane)).toEqual({ mode, dice });
});

test("one die named without a mode rolls as no number does", () => {
  expect(rollCheck(12, undefined, fixedDie(7).die, 1)).toEqual(check(12, undefined, 7));
});

test.each<[DeathRolls, CheckOutcome, DeathRolls]>([
  [{ successes: 0, failures: 0 }, "success", { successes: 1, failures: 0 }],
  [{ successes: 0, failures: 0 }, "failure", { successes: 0, failures: 1 }],
  [{ successes: 0, failures: 0 }, "dragon", { successes: 2, failures: 0 }],
  [{ successes: 0, failures: 0 }, "demon", { successes: 0, failures: 2 }],
  [{ successes: 2, failures: 1 }, "dragon", { successes: 3, failures: 1 }],
  [{ successes: 1, failures: 2 }, "demon", { successes: 1, failures: 3 }],
  [{ successes: 2, failures: 0 }, "success", { successes: 3, failures: 0 }],
  [{ successes: 3, failures: 1 }, "success", { successes: 3, failures: 1 }],
  [{ successes: 1, failures: 3 }, "failure", { successes: 1, failures: 3 }],
])("death rolls at %j count a %s as %j and leave the counts given as they were", (before, outcome, after) => {
  const given = { ...before };
  expect(countDeathRoll(given, outcome)).toEqual(after);
  expect(given).toEqual(before);
});

test("death rolls are decided once either count is full", () => {
  const decided = ([successes, failures]: number[]) => deathRollsDecided({ successes: successes!, failures: failures! });
  expect([[0, 0], [2, 2], [3, 0], [0, 3]].map(decided)).toEqual([false, false, true, true]);
});
