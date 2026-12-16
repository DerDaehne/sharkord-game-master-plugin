// Type-checked only, never run: each @ts-expect-error fails `bun run check-types` once the guard lets its line through.
import { expect } from "bun:test";

declare const container: HTMLElement;
declare const element: HTMLElement;
declare const maybe: HTMLElement | undefined;
declare const button: (text: string) => HTMLButtonElement | undefined;

export function forbidden() {
  // @ts-expect-error a focused element
  expect(document.activeElement).toBe(element);
  // @ts-expect-error an element variable
  expect(element).toBe(element);
  // @ts-expect-error a query result
  expect(container.querySelector("h2")).toBeNull();
  // @ts-expect-error a helper's result
  expect(maybe).toBeUndefined();
  // @ts-expect-error a NodeList
  expect(container.querySelectorAll("li")).toHaveLength(2);
  // @ts-expect-error an array of elements
  expect(Array.from(container.querySelectorAll("li"))).toEqual([]);
  // @ts-expect-error an array of elements that may be missing
  expect([button("Save"), button("Discard")]).toEqual([undefined, undefined]);
  // @ts-expect-error a negated toBeDefined
  expect(element).not.toBeDefined();
}

export function allowed() {
  expect(element).toBeDefined();
  expect(element.textContent).toBe("a");
  expect(element === maybe).toBe(true);
  expect(container.querySelectorAll("li").length).toBe(2);
  expect([]).toEqual([]);
  expect([] as any[]).toEqual([]);
  expect(container.childElementCount > 0 ? [] : undefined).toBeUndefined();
  expect(1 as any).toBe(1);
}
