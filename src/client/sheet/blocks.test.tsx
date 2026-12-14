import "../test-dom";
import { afterEach, expect, mock, test } from "bun:test";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { CharacterPatch } from "../../contract";
import { sampleCharacter } from "../sample-character";
import { CharacterSheet, SheetAttributes, SheetEquipment, SheetHeader, SheetNotes, SheetPools, SheetSkills } from "./blocks";
import type { SheetBlockProps } from "./fields";

const { createRoot } = await import("react-dom/client");
let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function render(node: ReactNode): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(node));
  return container;
}

const controls = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLInputElement>("input, select, textarea"));
const byLabel = (container: HTMLElement, text: string) => {
  const label = Array.from(container.querySelectorAll("label")).find((candidate) => candidate.textContent === text);
  return container.ownerDocument.getElementById(label!.htmlFor) as HTMLInputElement;
};

function typeInto(input: HTMLInputElement, value: string) {
  // React tracks the value it set; the prototype's setter bypasses that, as typing does.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
}

const blocks: [string, (props: SheetBlockProps) => ReactNode, string[]][] = [
  ["header", SheetHeader, ["Asta", "Human", "Hunter", "Bone pendant"]],
  ["attributes", SheetAttributes, ["15", "d4"]],
  ["pools", SheetPools, ["9", "14", "11"]],
  ["skills", SheetSkills, ["Sneaking", "14"]],
  ["equipment", SheetEquipment, ["Longbow", "Leather vest", "Rope", "115"]],
  ["notes", SheetNotes, ["Owes the ferryman a favour."]],
];

test.each(blocks)("the %s block renders read-only from its props alone, without a network call", (_, Block, values) => {
  const fetchSpy = mock(() => Promise.reject(new Error("no network in a sheet block")));
  const realFetch = globalThis.fetch;
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  try {
    const container = render(<Block character={sampleCharacter()} onChange={() => {}} readOnly />);
    const shown = controls(container).map((control) => control.value);
    expect(shown).toEqual(expect.arrayContaining(values));
    expect(container.querySelectorAll("button")).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a read-only sheet sends no change when any control is clicked or changed", () => {
  const patches: CharacterPatch[] = [];
  const container = render(<CharacterSheet character={sampleCharacter()} onChange={(patch) => patches.push(patch)} readOnly />);
  const all = controls(container);
  expect(all.filter((control) => control.type === "checkbox").length).toBeGreaterThan(0);
  for (const control of all) act(() => control.click());
  expect(patches).toEqual([]);
});

test("the armor rating cannot be edited while the armor slot is empty", () => {
  const container = render(<CharacterSheet character={sampleCharacter({ armor: null, helmet: null })} onChange={() => {}} />);
  expect(byLabel(container, "Armor rating").readOnly).toBe(true);
  expect(byLabel(container, "Helmet rating").readOnly).toBe(true);
});

test("the armor rating can be edited once the armor has a name", () => {
  const container = render(<CharacterSheet character={sampleCharacter({ armor: { name: "Vest", rating: 1 } })} onChange={() => {}} />);
  expect(byLabel(container, "Armor rating").readOnly).toBe(false);
});

test("every control of the whole sheet has a visible label linked by id", () => {
  const container = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} />);
  const labelled = controls(container).filter((control) =>
    Array.from(container.querySelectorAll("label")).some((label) => label.htmlFor === control.id && label.textContent !== ""),
  );
  expect(controls(container).length).toBeGreaterThan(40);
  expect(labelled).toHaveLength(controls(container).length);
});

test("a field error shows at its field, marked invalid and linked by aria-describedby", () => {
  const errors = { "hp.max": "must be a whole number from 1 to 30" };
  const container = render(<SheetPools character={sampleCharacter()} onChange={() => {}} errors={errors} />);
  const max = byLabel(container, "HP max");
  const current = byLabel(container, "HP current");
  expect(max.getAttribute("aria-invalid")).toBe("true");
  expect(document.getElementById(max.getAttribute("aria-describedby")!)?.textContent).toBe(errors["hp.max"]);
  expect(current.hasAttribute("aria-invalid")).toBe(false);
});

test("changing a pool's max sends only that value in merge form", () => {
  const patches: CharacterPatch[] = [];
  const container = render(<SheetPools character={sampleCharacter()} onChange={(patch) => patches.push(patch)} />);
  typeInto(byLabel(container, "HP max"), "20");
  expect(patches).toEqual([{ hp: { max: 20 } }]);
});

test("renaming a skill sends the whole list with that entry changed", () => {
  const patches: CharacterPatch[] = [];
  const character = sampleCharacter();
  const container = render(<SheetSkills character={character} onChange={(patch) => patches.push(patch)} />);
  typeInto(byLabel(container, "Skill"), "Hiding");
  expect(patches).toEqual([{ skills: [{ ...character.skills[0]!, name: "Hiding" }] }]);
});
