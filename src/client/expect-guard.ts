// Type guard for client tests: no matcher but `toBeDefined` on a DOM element or a list of elements.
//
// Why: when `expect(element).toBe(...)` (or toBeNull, .not, ...) fails, bun prints the whole
// element with its React fiber graph. One failing assertion on a small tree measured 1.4 GB of
// memory and 675 MB of output; one mutation probe reached 40 GB before the OOM killer ended it.
// `toHaveLength` is banned to be safe; its output was not measured.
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
type ElementLike = Node | NodeList | HTMLCollection;
// An array counts by its items, so `never[]` (from `expect([])`) and `any[]` hold none.
type ItemOrSelf<T> = T extends readonly (infer Item)[] ? Item : T;

type HoldsElement<T> =
  IsAny<ItemOrSelf<T>> extends true ? false : [Extract<ItemOrSelf<T>, ElementLike>] extends [never] ? false : true;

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
