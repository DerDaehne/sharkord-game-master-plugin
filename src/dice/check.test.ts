import { expect, test } from "bun:test";
import { CHECK_DIE_SIDES, MAX_CHECK_VALUE, MIN_CHECK_VALUE, rollCheck } from "./check";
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
