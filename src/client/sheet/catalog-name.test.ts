import { expect, test } from "bun:test";
import { followName } from "./catalog-name";

// No two names in today's skills and heroic abilities begin alike, so this catalog is made up.
const PRICES = new Map([
  ["rope", 1],
  ["rope ladder", 5],
]);
const price = { find: (name: string) => PRICES.get(name), valuesOf: (entry: number) => [entry] as const, initial: 0 };

test("a catalog name that begins with another catalog name brings its own value", () => {
  expect([followName(price, "rope", "rope ladder", 1), followName(price, "rope ladder", "rope", 5)]).toEqual([5, 1]);
});

test("a catalog name with words of the player's own added keeps the value", () => {
  expect(followName(price, "rope", "rope of silk", 1)).toBe(1);
});
