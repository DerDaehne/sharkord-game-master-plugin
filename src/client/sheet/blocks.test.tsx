import "../test-dom";
import { afterEach, expect, mock, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { CharacterPatch, CharacterView } from "../../contract";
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

/** The visible text that names a control: its label's, or that of the elements aria-labelledby points to. */
function nameOf(control: HTMLElement): string {
  const labelledBy = control.getAttribute("aria-labelledby");
  if (labelledBy !== null) return labelledBy.split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
  const label = Array.from(document.querySelectorAll("label")).find((candidate) => candidate.htmlFor === control.id);
  return label?.textContent ?? "";
}

/** The one control named by the text, like Testing Library's getByLabelText. */
const byLabel = (container: HTMLElement, text: string) => {
  const named = controls(container).filter((control) => nameOf(control) === text);
  expect(named).toHaveLength(1);
  return named[0]!;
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

test("every control of the whole sheet is named by visible text linked by id", () => {
  const container = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} />);
  const named = controls(container).filter((control) => nameOf(control) !== "");
  expect(controls(container).length).toBeGreaterThan(40);
  expect(named).toHaveLength(controls(container).length);
});

test("Notes shows once and names the notes field", () => {
  const container = render(<SheetNotes character={sampleCharacter()} onChange={() => {}} />);
  const shown = Array.from(container.querySelectorAll("h2, label")).filter((element) => element.textContent === "Notes");
  expect(shown).toHaveLength(1);
  expect(byLabel(container, "Notes").value).toBe("Owes the ferryman a favour.");
});

test("a remove button shows a short text and names its row for screen readers", () => {
  const patches: CharacterPatch[] = [];
  const character = sampleCharacter({ skills: [{ ...sampleCharacter().skills[0]!, name: "Hiding" }, sampleCharacter().skills[0]!] });
  const container = render(<SheetSkills character={character} onChange={(patch) => patches.push(patch)} />);
  const remove = Array.from(container.querySelectorAll("button")).filter((button) => button.textContent === "Remove");
  expect(remove.map((button) => button.getAttribute("aria-label"))).toEqual(["Remove skill 1", "Remove skill 2"]);
  act(() => remove[0]!.click());
  expect(patches).toEqual([{ skills: [character.skills[1]!] }]);
});

test("every control of a read-only sheet is dimmed and marked aria-readonly", () => {
  const container = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} readOnly />);
  const locked = controls(container).filter((control) => control.getAttribute("aria-readonly") === "true" && control.style.opacity === "0.5");
  expect(controls(container).length).toBeGreaterThan(40);
  expect(locked).toHaveLength(controls(container).length);
});

test("an empty armor slot dims its rating and marks it aria-readonly, a named one does not", () => {
  const container = render(<CharacterSheet character={sampleCharacter({ armor: { name: "Vest", rating: 1 }, helmet: null })} onChange={() => {}} />);
  const helmet = byLabel(container, "Helmet rating");
  const armor = byLabel(container, "Armor rating");
  expect([helmet.getAttribute("aria-readonly"), helmet.style.opacity]).toEqual(["true", "0.5"]);
  expect([armor.hasAttribute("aria-readonly"), armor.style.opacity]).toEqual([false, ""]);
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

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : [join(dir, entry.name)]));
}

// The host's Tailwind generates only the classes that occur in its ui sources.
test("every class on the sheet occurs in the host's ui sources", () => {
  const uiDir = new URL("../../../.repos/sharkord/packages/ui/src", import.meta.url).pathname;
  if (!existsSync(uiDir)) throw new Error(`HOST_SOURCES_MISSING: ${uiDir} does not exist; run \`bun run setup\` to check out the pinned host sources`);
  const hostTokens = new Set(sourceFiles(uiDir).flatMap((path) => readFileSync(path, "utf8").split(/[\s'"`{}()]+/)));
  const errors = { name: "x", notes: "x", "hp.max": "x" };
  const sheet = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} errors={errors} />);
  const classes = Array.from(sheet.querySelectorAll("[class]")).flatMap((element) => Array.from(element.classList));
  expect(classes.length).toBeGreaterThan(100);
  expect([...new Set(classes)].filter((token) => !hostTokens.has(token))).toEqual([]);
});

test.each([
  ["notes", "Notes", SheetNotes],
  ["conditions.exhausted", "Exhausted", SheetAttributes],
  ["skills[0].attribute", "Attribute", SheetSkills],
  ["name", "Name", SheetHeader],
] as const)("an error at %s shows at that field, marked invalid and linked by aria-describedby", (path, label, Block) => {
  const errors = { [path]: "contains characters that are not allowed" };
  const container = render(<Block character={sampleCharacter()} onChange={() => {}} errors={errors} />);
  const field = byLabel(container, label);
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe(errors[path]);
});

test.each([
  ["Remove weapon", { weapons: [sampleCharacter().weapons[0]!, sampleCharacter().weapons[0]!] }],
  ["Remove item", { gear: [sampleCharacter().gear[0]!, sampleCharacter().gear[0]!] }],
] satisfies [string, Partial<CharacterView>][])("each %s button names its row for screen readers", (prefix, lists) => {
  const container = render(<SheetEquipment character={sampleCharacter(lists)} onChange={() => {}} />);
  const remove = Array.from(container.querySelectorAll("button")).filter((button) => button.getAttribute("aria-label")?.startsWith(prefix));
  expect(remove.map((button) => [button.textContent, button.getAttribute("aria-label")])).toEqual([
    ["Remove", `${prefix} 1`],
    ["Remove", `${prefix} 2`],
  ]);
});

test("every select of a read-only sheet is disabled", () => {
  const container = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} readOnly />);
  const selects = Array.from(container.querySelectorAll("select"));
  expect(selects.length).toBeGreaterThan(0);
  expect(selects.every((select) => select.disabled)).toBe(true);
});
