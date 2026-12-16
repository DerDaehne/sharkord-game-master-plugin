// Type guard for client tests: no matcher but `toBeDefined` on a DOM element or a list of elements.
//
// Why: when `expect(element).toBe(...)` (or toBeNull, toHaveLength, .not, ...) fails, bun prints
// the whole element with its React fiber graph. On a small tree that measured 1.4 GB of memory
// and 675 MB of output; a larger one took 40 GB.
//
// Instead, compare a boolean or a number so a failure prints one short line:
//   expect(rowOf("Brann") === undefined).toBe(true)
//   expect(container.querySelectorAll("li").length).toBe(2)
//   expect(el.textContent).toBe("a")
//
// `toBeDefined` stays allowed: it only fails on `undefined`, which prints as `undefined`.
// This file only affects the type check (`bun run check-types`); nothing imports it.
import type { Matchers } from "bun:test";

type IsAny<T> = 0 extends 1 & T ? true : false;
type ElementLike = Node | NodeList | HTMLCollection | readonly Node[];

// `expect([])` infers `never[]`, and `any[]` is assignable to everything: neither holds an element.
type HoldsElement<T> =
  IsAny<T> extends true
    ? false
    : [Extract<T, ElementLike>] extends [never]
      ? false
      : [T] extends [readonly unknown[]]
        ? IsAny<T[number]> extends true
          ? false
          : [T[number]] extends [never]
            ? false
            : true
        : true;

export type ElementValueOnlyAllowsToBeDefined_CompareABooleanOrLengthInstead<T> = Pick<
  Matchers<T>,
  "toBeDefined"
>;

declare module "bun:test" {
  interface Expect {
    <T>(
      actual: T,
      customFailMessage?: string,
    ): HoldsElement<T> extends true
      ? ElementValueOnlyAllowsToBeDefined_CompareABooleanOrLengthInstead<T>
      : Matchers<T>;
  }
}
