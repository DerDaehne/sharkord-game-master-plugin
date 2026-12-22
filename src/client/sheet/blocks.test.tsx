import "../test-dom";
import { afterEach, expect, mock, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, useState, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { ATTRIBUTE_KEYS, type Ability, type CharacterPatch, type CharacterView, type Skill } from "../../contract";
import { HEROIC_ABILITIES, normalizeName, SKILLS } from "../../content";
import { TEXT_LIMITS } from "../../text-limits.fixture";
import type { Language } from "../../texts";
import { sampleCharacter } from "../sample-character";
import { installSdkMock, resetUserData, setUserData } from "../sdk-mock";
import type { SheetBlockProps } from "./fields";

// The blocks read the user's language through the SDK, which only exists in the running client.
installSdkMock();
const { CharacterSheet, SheetAbilities, SheetAttributes, SheetEquipment, SheetHeader, SheetNotes, SheetPools, SheetSkills } = await import("./blocks");
const { createRoot } = await import("react-dom/client");
let root: Root | undefined;
// happy-dom's observer never reports, so a table stays in cards unless a test sets a width.
const NoOpResizeObserver = globalThis.ResizeObserver;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  globalThis.ResizeObserver = NoOpResizeObserver;
  resetUserData();
});

/** Makes every observed element report this width, as a container of that width would. */
function containerWidth(width: number) {
  globalThis.ResizeObserver = class {
    report: ResizeObserverCallback;
    constructor(report: ResizeObserverCallback) {
      this.report = report;
    }
    observe(target: Element) {
      this.report([{ target, contentRect: { width } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

/** Observers whose reports the test drives, each with a flag for whether it was disconnected. */
function controllableObservers() {
  const live: { report: (width: number) => void; disconnected: boolean }[] = [];
  globalThis.ResizeObserver = class {
    entry = { report: (_: number) => {}, disconnected: false };
    callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
      live.push(this.entry);
    }
    observe(target: Element) {
      this.entry.report = (width) => this.callback([{ target, contentRect: { width } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {
      this.entry.disconnected = true;
    }
  } as unknown as typeof ResizeObserver;
  return live;
}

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

// A failing assertion on DOM elements prints happy-dom's whole object graph, which takes gigabytes:
// assertions here compare texts, ids, counts or booleans instead.

/** The one control named by the text, like Testing Library's getByLabelText. */
const byLabel = (container: HTMLElement, text: string) => {
  const named = controls(container).filter((control) => nameOf(control) === text);
  expect({ text, found: named.length }).toEqual({ text, found: 1 });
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
  ["abilities", SheetAbilities, ["Night eyes", "innate", "", "Steady hand", "heroic", "3"]],
  ["equipment", SheetEquipment, ["Longbow", "Leather vest", "Rope", "115"]],
  ["notes", SheetNotes, ["Owes the ferryman a favour."]],
];

test.each(blocks)("the %s block renders from its props alone, without a network call", (_, Block, values) => {
  const fetchSpy = mock(() => Promise.reject(new Error("no network in a sheet block")));
  const realFetch = globalThis.fetch;
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  try {
    const container = render(<Block character={sampleCharacter()} onChange={() => {}} />);
    const shown = controls(container).map((control) => control.value);
    expect(shown).toEqual(expect.arrayContaining(values));
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    globalThis.fetch = realFetch;
  }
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
  expect(named.length).toBe(controls(container).length);
});

test("Notes shows once and names the notes field", () => {
  const container = render(<SheetNotes character={sampleCharacter()} onChange={() => {}} />);
  const shown = Array.from(container.querySelectorAll("h2, label")).filter((element) => element.textContent === "Notes");
  expect(shown.length).toBe(1);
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

test("an empty armor slot dims its rating and marks it aria-readonly, a named one does not", () => {
  const container = render(<CharacterSheet character={sampleCharacter({ armor: { name: "Vest", rating: 1 }, helmet: null })} onChange={() => {}} />);
  const helmet = byLabel(container, "Helmet rating");
  const armor = byLabel(container, "Armor rating");
  expect([helmet.getAttribute("aria-readonly"), helmet.style.opacity]).toEqual(["true", "0.5"]);
  expect([armor.hasAttribute("aria-readonly"), armor.style.opacity]).toEqual([false, ""]);
});

test("a field error shows at its field, marked invalid and linked by aria-describedby", () => {
  const errors = { "hp.max": "Must be a whole number from 1 to 30." };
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

const labelsOf = (container: HTMLElement) => Array.from(container.querySelectorAll("label"), (label) => label.textContent);

test("at 0 HP two fields for the death rolls follow the HP row, each from 0 to 3 and sending only its own count", () => {
  const patches: CharacterPatch[] = [];
  const dying = sampleCharacter({ hp: { current: 0, max: 14 }, deathRolls: { successes: 1, failures: 2 } });
  const container = render(<SheetPools character={dying} onChange={(patch) => patches.push(patch)} />);
  const fields = ["Death roll successes", "Death roll failures"].map((label) => byLabel(container, label) as HTMLInputElement);

  expect(labelsOf(container)).toEqual(["HP current", "HP max", "Death roll successes", "Death roll failures", "WP current", "WP max"]);
  expect(fields.map(({ type, min, max, value }) => [type, min, max, value])).toEqual([
    ["number", "0", "3", "1"],
    ["number", "0", "3", "2"],
  ]);
  typeInto(fields[1]!, "3");
  expect(patches).toEqual([{ deathRolls: { failures: 3 } }]);
});

test("above 0 HP the form has no fields for the death rolls", () => {
  const container = render(<SheetPools character={sampleCharacter({ hp: { current: 1, max: 14 } })} onChange={() => {}} />);
  expect(labelsOf(container)).toEqual(["HP current", "HP max", "WP current", "WP max"]);
});

test("renaming a skill sends the whole list with that entry changed", () => {
  const patches: CharacterPatch[] = [];
  const character = sampleCharacter({ skills: [{ ...sampleCharacter().skills[0]!, name: "Tracking" }] });
  const container = render(<SheetSkills character={character} onChange={(patch) => patches.push(patch)} />);
  typeInto(byLabel(container, "Skill"), "Hiding");
  expect(patches).toEqual([{ skills: [{ ...character.skills[0]!, name: "Hiding" }] }]);
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : [join(dir, entry.name)]));
}

// The host's Tailwind generates only the classes that occur in its ui sources.
test.each([
  ["card", 300],
  ["table", 1000],
])("every class on the sheet in %s layout occurs in the host's ui sources", (_, width) => {
  const uiDir = join(import.meta.dir, "../../../.repos/sharkord/packages/ui/src");
  if (!existsSync(uiDir)) throw new Error(`HOST_SOURCES_MISSING: ${uiDir} does not exist; run \`bun run setup\` to check out the pinned host sources`);
  const hostTokens = new Set(sourceFiles(uiDir).flatMap((path) => readFileSync(path, "utf8").split(/[\s'"`{}()]+/)));
  const errors = { name: "x", notes: "x", "hp.max": "x", "deathRolls.failures": "x" };
  containerWidth(width);
  const sheet = render(<CharacterSheet character={sampleCharacter({ hp: { current: 0, max: 14 } })} onChange={() => {}} errors={errors} />);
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

const rowsOf = (table: Element) => Array.from(table.querySelectorAll('[role="row"]'));
const tableNamed = (container: HTMLElement, label: string) => container.querySelector(`[role="table"][aria-label="${label}"]`);
const tablesShown = (container: HTMLElement) => Array.from(container.querySelectorAll('[role="table"]')).map((table) => table.getAttribute("aria-label"));
const skill = sampleCharacter().skills[0]!;
const weapon = sampleCharacter().weapons[0]!;

test.each([
  [
    "Skills",
    SheetSkills,
    ["Skill", "Attribute", "Value", "Trained", "Adv.", "Remove"],
    { skills: [skill, { ...skill, name: "Hiding" }] },
    ["Sneaking", "Hiding"],
  ],
  ["Abilities", SheetAbilities, ["Ability", "Kind", "WP cost", "Remove"], {}, ["Night eyes", "Steady hand"]],
  [
    "Weapons",
    SheetEquipment,
    ["Weapon", "Grip", "Range", "Damage", "Durability", "Features", "Remove"],
    { weapons: [weapon, { ...weapon, name: "Dagger" }] },
    ["Longbow", "Dagger"],
  ],
] satisfies [string, (props: SheetBlockProps) => ReactNode, string[], Partial<CharacterView>, string[]][])(
  "%s show one header row of column headers and one row per entry once the table fits its container",
  (label, Block, headers, lists, names) => {
    containerWidth(1000);
    const container = render(<Block character={sampleCharacter(lists)} onChange={() => {}} />);
    const [header, ...entries] = rowsOf(tableNamed(container, label)!);
    expect(Array.from(header!.children).map((cell) => [cell.getAttribute("role"), cell.textContent])).toEqual(headers.map((text) => ["columnheader", text]));
    expect(entries.map((row) => row.querySelectorAll('[role="cell"]').length)).toEqual([headers.length, headers.length]);
    expect(entries.map((row) => row.querySelector("input")!.value)).toEqual(names);
  },
);

test("a table too narrow for its rows shows each entry as a card with its labels visible", () => {
  containerWidth(300);
  const container = render(<SheetSkills character={sampleCharacter()} onChange={() => {}} />);
  expect(Array.from(container.querySelectorAll("[role]")).map((element) => element.getAttribute("role"))).toEqual([]);
  const labels = Array.from(container.querySelectorAll("label"));
  expect(labels.map((label) => [label.textContent, label.classList.contains("sr-only")])).toEqual(
    ["Skill", "Attribute", "Value", "Trained", "Advancement"].map((text) => [text, false]),
  );
});

test("every field in a table row keeps its own label for screen readers, hidden under the column header", () => {
  containerWidth(1000);
  const container = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} />);
  const inRows = Array.from(container.querySelectorAll('[role="row"] label'));
  const rowLabels = [
    ...["Skill", "Attribute", "Value", "Trained", "Advancement"],
    ...["Ability", "Kind", "WP cost", "Ability", "Kind", "WP cost"],
    ...["Weapon", "Grip", "Range", "Damage", "Durability", "Features"],
  ];
  expect(inRows.map((label) => [label.textContent, label.classList.contains("sr-only")])).toEqual(rowLabels.map((text) => [text, true]));
  expect(controls(container).filter((control) => nameOf(control) === "").map((control) => control.id)).toEqual([]);
});

test.each([
  ["fills its table cell", 1000, ["100%", "1"]],
  ["keeps its own width in a card", 300, ["220px", ""]],
])("a text field %s", (_, width, expected) => {
  containerWidth(width);
  const container = render(<SheetEquipment character={sampleCharacter()} onChange={() => {}} />);
  const features = byLabel(container, "Features");
  expect([features.style.width, features.parentElement!.style.flexGrow]).toEqual(expected);
});

test("an error in a table row shows at its field, marked invalid and linked by aria-describedby", () => {
  containerWidth(1000);
  const errors = { "weapons[0].damage": "Must be at most 20 characters long." };
  const container = render(<SheetEquipment character={sampleCharacter()} onChange={() => {}} errors={errors} />);
  const damage = byLabel(container, "Damage");
  expect(damage.closest('[role="cell"]') !== null).toBe(true);
  expect(damage.id.endsWith("weapons[0].damage")).toBe(true);
  expect(damage.getAttribute("aria-invalid")).toBe("true");
  expect(document.getElementById(damage.getAttribute("aria-describedby")!)?.textContent).toBe(errors["weapons[0].damage"]);
});

test("the equipment block is divided under the sub-headings Weapons, Armor, Gear and Coins", () => {
  const container = render(<SheetEquipment character={sampleCharacter()} onChange={() => {}} />);
  const headingAbove: Record<string, string> = {};
  let heading = "";
  for (const element of Array.from(container.querySelectorAll("h2, h3, input"))) {
    if (element instanceof HTMLInputElement) headingAbove[element.value] = heading;
    else heading = `${element.tagName} ${element.textContent}`;
  }
  expect(Array.from(container.querySelectorAll("h3")).map((h3) => h3.textContent)).toEqual(["Weapons", "Armor", "Gear", "Coins"]);
  const above = ["Longbow", "Leather vest", "Rope", "115"].map((value) => headingAbove[value]);
  expect(above).toEqual(["H3 Weapons", "H3 Armor", "H3 Gear", "H3 Coins"]);
});

test("armor and helmet each show their name and rating as one pair", () => {
  const container = render(<SheetEquipment character={sampleCharacter({ helmet: { name: "Cap", rating: 1 } })} onChange={() => {}} />);
  const rowOf = (label: string) => byLabel(container, label).parentElement!.parentElement!;
  const [armor, helmet] = [rowOf("Armor"), rowOf("Helmet")];
  expect([rowOf("Armor rating") === armor, rowOf("Helmet rating") === helmet, armor === helmet]).toEqual([true, true, false]);
  expect([armor, helmet].map((row) => row.querySelectorAll("input").length)).toEqual([2, 2]);
});

test("the attributes show as six tiles in one grid, each with its name visible, its value and its condition", () => {
  const container = render(<SheetAttributes character={sampleCharacter()} onChange={() => {}} />);
  const tiles = ATTRIBUTE_KEYS.map((key) => byLabel(container, key).parentElement!.parentElement!);
  const grid = tiles[0]!.parentElement!;
  expect(Array.from(grid.children).map((child, index) => child === tiles[index])).toEqual(tiles.map(() => true));
  const shown = tiles.map((tile) => {
    const name = tile.querySelector("label")!;
    const value = tile.querySelector<HTMLInputElement>('input[type="number"]')!;
    const condition = tile.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    return [name.textContent, name.classList.contains("sr-only"), value.value, nameOf(condition), condition.checked];
  });
  expect(shown).toEqual([
    ["STR", false, "12", "Exhausted", false],
    ["CON", false, "14", "Sickly", false],
    ["AGL", false, "15", "Dazed", true],
    ["INT", false, "10", "Angry", false],
    ["WIL", false, "11", "Scared", false],
    ["CHA", false, "8", "Disheartened", false],
  ]);
});

test("the sheet's blocks come in reading order and none is moved with CSS order", () => {
  const container = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} />);
  const headings = Array.from(container.querySelectorAll("h2")).map((h2) => h2.textContent);
  expect(headings).toEqual(["Character", "Attributes and conditions", "Hit points and willpower", "Skills", "Abilities", "Equipment", "Notes"]);
  const ordered = Array.from(container.querySelectorAll<HTMLElement>("*")).filter((element) => element.style.order !== "");
  expect(ordered.map((element) => `${element.tagName} order ${element.style.order}`)).toEqual([]);
});

// What each table needs, summed from its columns: skills 112 + 148 + 88 + 64 + 48, abilities
// 112 + 200 + 88 and weapons 112 + 72 + 72 + 72 + 88 + 112, each with an 80 px remove column and a
// gap of 8 between columns.
const SKILLS_NEED = 112 + 148 + 88 + 64 + 48 + 80 + 5 * 8;
const ABILITIES_NEED = 112 + 200 + 88 + 80 + 3 * 8;
const WEAPONS_NEED = 112 + 72 + 72 + 72 + 88 + 112 + 80 + 6 * 8;
// Three attribute tiles of at least 120 px with a gap of 8 between them.
const THREE_TILES_NEED = 3 * 120 + 2 * 8;
// A section's padding and border, on both sides.
const SECTION_INSET = 2 * (12 + 1);

// happy-dom does no layout, so this pins the styles the browser measurement relies on.
test("the columns wrap, and side by side each fits three attribute tiles or the weapons table as rows", () => {
  const container = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} />);
  const sectionNamed = (title: string) => Array.from(container.querySelectorAll("h2")).find((h2) => h2.textContent === title)!.closest("section")!;
  const left = sectionNamed("Attributes and conditions").parentElement!;
  const right = sectionNamed("Skills").parentElement!;
  const tiles = byLabel(container, "STR").parentElement!.parentElement!.parentElement!.style.gridTemplateColumns;
  expect({
    wraps: left.parentElement!.style.flexWrap,
    sideBySide: left.parentElement === right.parentElement,
    leftFitsTiles: Number.parseFloat(left.style.flexBasis) - SECTION_INSET >= THREE_TILES_NEED,
    rightFitsWeapons: Number.parseFloat(right.style.flexBasis) - SECTION_INSET >= WEAPONS_NEED,
    abilitiesInRight: sectionNamed("Abilities").parentElement === right,
    abilitiesNoWider: ABILITIES_NEED <= WEAPONS_NEED,
    tilesFillLines: tiles.startsWith("repeat(auto-fit"),
    tileMinimum: tiles.includes("120px"),
  }).toEqual({
    wraps: "wrap",
    sideBySide: true,
    leftFitsTiles: true,
    rightFitsWeapons: true,
    abilitiesInRight: true,
    abilitiesNoWider: true,
    tilesFillLines: true,
    tileMinimum: true,
  });
});

test.each([
  ["Skills", SheetSkills, SKILLS_NEED],
  ["Abilities", SheetAbilities, ABILITIES_NEED],
  ["Weapons", SheetEquipment, WEAPONS_NEED],
] satisfies [string, (props: SheetBlockProps) => ReactNode, number][])(
  "%s become rows at exactly the width their columns need and cards one pixel below",
  (label, Block, needed) => {
    const live = controllableObservers();
    const container = render(<Block character={sampleCharacter()} onChange={() => {}} />);
    act(() => live[0]!.report(needed - 1));
    const below = tablesShown(container);
    act(() => live[0]!.report(needed));
    expect([below, tablesShown(container)]).toEqual([[], [label]]);
  },
);

test("a table follows its container back and forth between rows and cards", () => {
  const live = controllableObservers();
  const container = render(<SheetSkills character={sampleCharacter()} onChange={() => {}} />);
  const seen = [tablesShown(container)];
  for (const width of [1000, 300, 1000]) {
    act(() => live[0]!.report(width));
    seen.push(tablesShown(container));
  }
  expect(seen).toEqual([[], ["Skills"], [], ["Skills"]]);
});

test("every observer a sheet started is disconnected when it unmounts", () => {
  const live = controllableObservers();
  render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} />);
  expect(live.length).toBe(3);
  act(() => root!.unmount());
  root = undefined;
  expect(live.map((entry) => entry.disconnected)).toEqual([true, true, true]);
});

/** Runs with every element as wide as this before any report; clientWidth rounds as a browser's does. */
function measuredWidth(width: number, run: () => void) {
  const prototype = HTMLElement.prototype;
  const stubs = { clientWidth: { get: () => Math.round(width) }, getBoundingClientRect: { value: () => ({ width }) } };
  const real = Object.keys(stubs).map((name) => [name, Object.getOwnPropertyDescriptor(prototype, name)] as const);
  for (const [name, stub] of Object.entries(stubs)) Object.defineProperty(prototype, name, { configurable: true, ...stub });
  try {
    run();
  } finally {
    for (const [name, descriptor] of real) {
      if (descriptor) Object.defineProperty(prototype, name, descriptor);
      else delete (prototype as unknown as Record<string, unknown>)[name];
    }
  }
}

test.each([
  ["already wide shows rows", 1000, ["Skills"]],
  ["a fraction of a pixel too narrow shows cards", SKILLS_NEED - 0.4, []],
  ["exactly as wide as it needs shows rows", SKILLS_NEED, ["Skills"]],
] satisfies [string, number, string[]][])("a container that is %s from the first render, before any report", (_, width, tables) => {
  measuredWidth(width, () => {
    const container = render(<SheetSkills character={sampleCharacter()} onChange={() => {}} />);
    expect(tablesShown(container)).toEqual(tables);
  });
});

test("a list with no entries shows no table, however wide the container", () => {
  containerWidth(1000);
  const container = render(<SheetSkills character={sampleCharacter({ skills: [] })} onChange={() => {}} />);
  expect(tablesShown(container)).toEqual([]);
});

test("the column headers of a table are visible, only the remove column's is for screen readers", () => {
  containerWidth(1000);
  const container = render(<SheetSkills character={sampleCharacter()} onChange={() => {}} />);
  const headers = Array.from(container.querySelectorAll('[role="columnheader"]'));
  expect(headers.map((header) => [header.textContent, header.classList.contains("sr-only")])).toEqual([
    ["Skill", false],
    ["Attribute", false],
    ["Value", false],
    ["Trained", false],
    ["Adv.", false],
    ["Remove", true],
  ]);
});

test("Remove in a table row removes that entry", () => {
  containerWidth(1000);
  const patches: CharacterPatch[] = [];
  const character = sampleCharacter({ skills: [skill, { ...skill, name: "Hiding" }] });
  const container = render(<SheetSkills character={character} onChange={(patch) => patches.push(patch)} />);
  const remove = container.querySelector<HTMLButtonElement>('[role="row"] button[aria-label="Remove skill 1"]')!;
  act(() => remove.click());
  expect(patches).toEqual([{ skills: [character.skills[1]!] }]);
});

test("no part of the sheet is moved with CSS order or tabindex in the table layout", () => {
  containerWidth(1000);
  const container = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} />);
  expect(tablesShown(container)).toEqual(["Skills", "Abilities", "Weapons"]);
  const moved = Array.from(container.querySelectorAll<HTMLElement>("*")).filter((element) => element.style.order !== "" || element.hasAttribute("tabindex"));
  expect(moved.map((element) => element.tagName)).toEqual([]);
});

const [innate, heroic] = sampleCharacter().abilities;
/** The controls with this role, as a native element has it, and this accessible name, in document order. */
const ROLE_SELECTORS = { combobox: "select", textbox: 'input[type="text"]' } as const;
const withRole = (container: HTMLElement, role: keyof typeof ROLE_SELECTORS, name: string) =>
  Array.from(container.querySelectorAll<HTMLInputElement & HTMLSelectElement>(ROLE_SELECTORS[role])).filter((control) => nameOf(control) === name);
function choose(select: HTMLSelectElement, value: string) {
  select.value = value;
  act(() => select.dispatchEvent(new Event("change", { bubbles: true })));
}
function renderAbilities(patches: CharacterPatch[], lists: Partial<CharacterView> = {}) {
  containerWidth(1000);
  return render(<SheetAbilities character={sampleCharacter(lists)} onChange={(patch) => patches.push(patch)} />);
}

test("each ability shows its name, its kind as a word and its WP cost in one table row", () => {
  const container = renderAbilities([]);
  const [, ...entries] = rowsOf(tableNamed(container, "Abilities")!);
  const shown = entries.map((row) => {
    const [name, cost] = Array.from(row.querySelectorAll("input"), (input) => input.value);
    const kind = row.querySelector("select")!;
    return [name, kind.selectedOptions[0]?.textContent, cost];
  });
  expect(shown).toEqual([
    ["Night eyes", "Innate", ""],
    ["Steady hand", "Heroic", "3"],
  ]);
});

test("the kind offers Innate and Heroic and stores innate and heroic", () => {
  const kind = withRole(renderAbilities([]), "combobox", "Kind")[0]!;
  expect(Array.from(kind.options, (option) => [option.value, option.textContent])).toEqual([
    ["innate", "Innate"],
    ["heroic", "Heroic"],
  ]);
});

test("Add ability sends the whole list with a heroic entry without name and cost at the end", () => {
  const patches: CharacterPatch[] = [];
  const container = renderAbilities(patches);
  act(() => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Add ability")!.click());
  expect(patches).toEqual([{ abilities: [innate!, heroic!, { name: "", kind: "heroic", wpCost: "" }] }]);
});

test.each([
  ["the name", (container: HTMLElement) => typeInto(withRole(container, "textbox", "Ability")[1]!, "Sure hand"), { ...heroic!, name: "Sure hand" }],
  ["the kind", (container: HTMLElement) => choose(withRole(container, "combobox", "Kind")[1]!, "innate"), { ...heroic!, kind: "innate" }],
  ["the WP cost", (container: HTMLElement) => typeInto(withRole(container, "textbox", "WP cost")[1]!, "variable"), { ...heroic!, wpCost: "variable" }],
] as const)("changing %s of the second ability sends the whole list with exactly that change", (_, change, changed) => {
  const patches: CharacterPatch[] = [];
  change(renderAbilities(patches));
  expect(patches).toEqual([{ abilities: [innate!, changed] }]);
});

test("Remove ability 2 removes the second entry, and each remove button names its row", () => {
  const patches: CharacterPatch[] = [];
  const container = renderAbilities(patches);
  const remove = Array.from(container.querySelectorAll("button")).filter((button) => button.textContent === "Remove");
  expect(remove.map((button) => button.getAttribute("aria-label"))).toEqual(["Remove ability 1", "Remove ability 2"]);
  act(() => remove[1]!.click());
  expect(patches).toEqual([{ abilities: [innate!] }]);
});

test.each(["name", "kind", "wpCost"])("an error at abilities[0].%s shows at that field, marked invalid and linked by aria-describedby", (key) => {
  const path = `abilities[0].${key}`;
  const errors = { [path]: "Must be 1 to 40 characters long." };
  const container = render(<SheetAbilities character={sampleCharacter()} onChange={() => {}} errors={errors} />);
  const field = controls(container).find((control) => control.id.endsWith(path))!;
  expect([field.getAttribute("aria-invalid"), document.getElementById(field.getAttribute("aria-describedby")!)?.textContent]).toEqual([
    "true",
    errors[path],
  ]);
  expect(controls(container).filter((control) => control.hasAttribute("aria-invalid")).length).toBe(1);
});

test("without abilities the section shows no table and no field, only its heading and Add ability", () => {
  const container = renderAbilities([], { abilities: [] });
  expect([tablesShown(container), controls(container).length, Array.from(container.querySelectorAll("h2, button"), (element) => element.textContent)]).toEqual([
    [],
    0,
    ["Abilities", "Add ability"],
  ]);
});

// Written out, not taken from the texts: the label a user finds each text field by.
const LABEL_OF: Record<string, string> = {
  name: "Name",
  kin: "Kin",
  profession: "Profession",
  age: "Age",
  weakness: "Weakness",
  memento: "Memento",
  "skills[0].name": "Skill",
  "abilities[0].name": "Ability",
  "abilities[0].wpCost": "WP cost",
  "weapons[0].name": "Weapon",
  "weapons[0].range": "Range",
  "weapons[0].damage": "Damage",
  "weapons[0].features": "Features",
  "armor.name": "Armor",
  "helmet.name": "Helmet",
  "gear[0].name": "Item",
  notes: "Notes",
};

test("every text field of the form carries the greatest length the server takes for it", () => {
  const character = sampleCharacter({ abilities: [{ name: "Night eyes", kind: "innate", wpCost: "" }], helmet: { name: "Cap", rating: 1 } });
  const container = render(<CharacterSheet character={character} onChange={() => {}} />);
  const shown = TEXT_LIMITS.map(({ path }) => {
    const control = byLabel(container, LABEL_OF[path]!);
    return { path, isThatField: control.id.endsWith(path), maxlength: control.getAttribute("maxlength") };
  });

  expect(shown).toEqual(TEXT_LIMITS.map(({ path, max }) => ({ path, isThatField: true, maxlength: String(max) })));
  expect(container.querySelectorAll('input[type="text"], textarea').length).toBe(17);
});

/** Draws a block in the language on a character that takes every change, as the edit form does. */
function renderLive(Block: (props: SheetBlockProps) => ReactNode, language: Language, lists: Partial<CharacterView>) {
  setUserData({ language });
  let latest = sampleCharacter(lists);
  function Live() {
    const [character, setCharacter] = useState(latest);
    latest = character;
    return <Block character={character} onChange={(patch) => setCharacter((current) => ({ ...current, ...patch }) as CharacterView)} />;
  }
  const container = render(<Live />);
  return { container, current: () => latest };
}

const newSkill = (name: string, attribute: Skill["attribute"] = "STR"): Skill => ({ name, attribute, value: 0, trained: false, advancement: false });
const heroicNamed = (name: string, wpCost = ""): Ability => ({ name, kind: "heroic", wpCost });
const nameField = (container: HTMLElement, list: "skills" | "abilities", index: number) =>
  controls(container).find((control) => control.id.endsWith(`${list}[${index}].name`))!;
/** The options of the list linked to a field; undefined for a field without one. */
function optionsOf(input: HTMLElement) {
  const listId = input.getAttribute("list");
  return listId === null ? undefined : Array.from(document.getElementById(listId)!.querySelectorAll("option"));
}
const offered = (input: HTMLElement) => optionsOf(input)?.map((option) => option.value);
/** Types the text one character at a time over what the field holds, and says after each what `read` finds. */
function typeEach<T>(input: HTMLInputElement, text: string, read: () => T): T[] {
  return Array.from(text, (_, index) => {
    typeInto(input, text.slice(0, index + 1));
    return read();
  });
}

test.each([
  ["en", ["Acrobatics", "Awareness", "Axes", "Bartering"], ["Staves", "Swimming", "Swords"]],
  ["de", ["Akrobatik", "Armbrüste", "Ausweichen", "Äxte"], ["Überzeugen", "Wahrnehmung", "Wildnisleben"]],
] as const)("a skill's name offers all 30 catalog names in the reader's language (%s) in alphabetical order", (language, first, last) => {
  const { container } = renderLive(SheetSkills, language, { skills: [newSkill("")] });
  const names = offered(nameField(container, "skills", 0))!;
  expect([names.length, names.slice(0, 4), names.slice(-3)]).toEqual([30, [...first], [...last]]);
  expect(names.toSorted()).toEqual(SKILLS.map(({ name }) => name[language]).toSorted());
});

test.each([
  ["en", ["Assassin", "Backstabbing", "Battle Cry"], ["Twin Shot", "Veteran", "Weasel"]],
  ["de", ["Adlerauge", "Beidhändiger Kampf", "Berserker"], ["Willensstark", "Wuchtschlag", "Wurfarm"]],
] as const)("a heroic ability's name offers all 44 catalog names in the reader's language (%s) in alphabetical order", (language, first, last) => {
  const { container } = renderLive(SheetAbilities, language, { abilities: [heroicNamed("")] });
  const names = offered(nameField(container, "abilities", 0))!;
  expect([names.length, names.slice(0, 3), names.slice(-3)]).toEqual([44, [...first], [...last]]);
  expect(names.toSorted()).toEqual(HEROIC_ABILITIES.map(({ name }) => name[language]).toSorted());
});

test("a suggestion carries only its value, which Firefox would hide behind a label", () => {
  const { container } = renderLive(SheetSkills, "de", { skills: [newSkill("")] });
  const [first] = optionsOf(nameField(container, "skills", 0))!;
  expect([first!.getAttributeNames(), first!.textContent]).toEqual([["value"], ""]);
});

test("names of other rows are not offered, in whichever language they are written; the row's own name is", () => {
  const skills = [newSkill("Swimming"), newSkill("  heimlichkeit "), newSkill("Reiten"), newSkill("Kochen")];
  const { container } = renderLive(SheetSkills, "de", { skills });
  const missing = (index: number) => {
    // a row with a name German does not know is offered the English names
    const names = offered(nameField(container, "skills", index))!;
    const missed = SKILLS.filter(({ name }) => !names.includes(name.de) && !names.includes(name.en));
    return missed.map(({ name }) => name.de).toSorted();
  };
  expect([0, 1, 2, 3].map(missing)).toEqual([
    ["Heimlichkeit", "Reiten"],
    ["Reiten", "Schwimmen"],
    ["Heimlichkeit", "Schwimmen"],
    ["Heimlichkeit", "Reiten", "Schwimmen"],
  ]);
});

test("abilities named in other rows are not offered, in whichever language they are written", () => {
  const { container } = renderLive(SheetAbilities, "de", { abilities: [heroicNamed("Eagle Eye"), heroicNamed("")] });
  const names = offered(nameField(container, "abilities", 1))!;
  expect([names.length, names.includes("Adlerauge")]).toEqual([43, false]);
});

test("only the names of skills and heroic abilities have a suggestion list, each its own", () => {
  const { container } = renderLive(CharacterSheet, "en", { skills: [newSkill("a"), newSkill("b")], abilities: [innate!, heroic!, heroic!] });
  const linked = controls(container).filter((control) => control.hasAttribute("list"));
  const paths = linked.map((control) => control.id.slice(control.id.search(/(skills|abilities)\[/)));
  expect(paths).toEqual(["skills[0].name", "skills[1].name", "abilities[1].name", "abilities[2].name"]);
  expect(new Set(linked.map((control) => control.getAttribute("list"))).size).toBe(4);
  expect(container.querySelectorAll("datalist").length).toBe(4);
});

test("a field with suggestions draws the browser's list dark, another text field is left as it was", () => {
  const { container } = renderLive(SheetAbilities, "en", { abilities: [heroicNamed("")] });
  const shown = Array.from(container.querySelectorAll("input"), (input) => input.style.colorScheme);
  expect(shown).toEqual(["dark", ""]);
});

test("no catalog name is longer than its field takes", () => {
  const { container } = renderLive(CharacterSheet, "en", { abilities: [heroicNamed("")] });
  const lengths = [nameField(container, "skills", 0), nameField(container, "abilities", 0)].map((input) => input.getAttribute("maxlength"));
  const names = [...SKILLS, ...HEROIC_ABILITIES].flatMap(({ name }) => [name.en, name.de]);
  expect(lengths).toEqual(["40", "40"]);
  expect(names.filter((name) => name.length > 40)).toEqual([]);
});

test.each([
  ["de", "", "Schwimmen", "Swimming"],
  ["de", "Schw", "Schwimmen", "Swimming"],
  ["de", "sCHw", "Schwimmen", "Swimming"],
  ["de", "fischen jag", "Jagen & Fischen", "Hunting & Fishing"],
  ["de", "Swo", "Swords", "Schwerter"],
  ["de", "hunt fish", "Hunting & Fishing", "Jagen & Fischen"],
  ["de", "of hand", "Sleight of Hand", "Fingerfertigkeit"],
  ["en", "", "Swimming", "Schwimmen"],
  ["en", "Sw", "Swimming", "Schwimmen"],
  ["en", "Schw", "Schwerter", "Swords"],
] as const)("a reader of %s who typed %p is offered %s and not %s", (language, typed, present, absent) => {
  const { container } = renderLive(SheetSkills, language, { skills: [newSkill("")] });
  const input = nameField(container, "skills", 0);
  typeInto(input, typed);
  const names = offered(input)!;
  expect([names.length, names.includes(present), names.includes(absent)]).toEqual([30, true, false]);
});

test("an ability's name falls back to the other language too", () => {
  const { container } = renderLive(SheetAbilities, "de", { abilities: [heroicNamed("")] });
  const input = nameField(container, "abilities", 0);
  typeInto(input, "Eagle");
  expect([offered(input)!.includes("Eagle Eye"), offered(input)!.includes("Adlerauge")]).toEqual([true, false]);
});

test.each([
  ["de", "Schwimmen", "AGL"],
  ["de", "Swimming", "AGL"],
  ["en", "Heilkunde", "INT"],
  ["en", "Persuasion", "CHA"],
  ["de", "  jagen  UND fischen ", "AGL"],
  ["de", "Speere", "STR"],
  ["de", "Schwimme", "STR"],
  ["de", "Kochen", "STR"],
] as const)("a new skill named at once by a reader of %s as %p has the attribute %s", (language, name, attribute) => {
  const { container, current } = renderLive(SheetSkills, language, { skills: [newSkill("")] });
  typeInto(nameField(container, "skills", 0), name);
  expect(current().skills).toEqual([newSkill(name, attribute)]);
});

test("a name typed one character at a time sets the attribute with its last one", () => {
  const { container, current } = renderLive(SheetSkills, "de", { skills: [newSkill("")] });
  const seen = typeEach(nameField(container, "skills", 0), "Schwimmen", () => current().skills[0]!.attribute);
  expect(seen).toEqual(["STR", "STR", "STR", "STR", "STR", "STR", "STR", "STR", "AGL"]);
});

test("a catalog name typed over another takes the attribute back at once and sets its own at the end", () => {
  const { container, current } = renderLive(SheetSkills, "de", { skills: [newSkill("Schwimmen", "AGL")] });
  const seen = typeEach(nameField(container, "skills", 0), "Heilkunde", () => current().skills[0]!.attribute);
  expect(seen).toEqual(["STR", "STR", "STR", "STR", "STR", "STR", "STR", "STR", "INT"]);
});

test("no catalog name begins another entry's name, so typing one never passes through another", () => {
  const clashes = [SKILLS, HEROIC_ABILITIES].flatMap((entries) => {
    const names = entries.flatMap(({ key, name }) => [name.en, name.de].map((text) => ({ key, text: normalizeName(text) })));
    return names.flatMap((a) => names.filter((b) => a.key !== b.key && b.text.startsWith(a.text)).map((b) => `${a.text} < ${b.text}`));
  });
  expect(clashes).toEqual([]);
});

test.each([
  ["another catalog name", "Schwimmen", "AGL", "Heilkunde", "INT"],
  ["an own name", "Schwimmen", "AGL", "Kochen", "STR"],
  ["nothing", "Schwimmen", "AGL", "", "STR"],
  ["the catalog name with something added", "Heimlichkeit", "AGL", "Heimlichkeit (Stadt)", "AGL"],
  ["the catalog name cut short", "Heimlichkeit", "AGL", "Heimlichkei", "STR"],
  ["the same skill in the other language", "Schwimmen", "AGL", "Swimming", "AGL"],
] as const)("a skill renamed to %s: %s (%s) becomes %p with %s", (_, before, attribute, after, expected) => {
  const { container, current } = renderLive(SheetSkills, "de", { skills: [newSkill(before, attribute)] });
  typeInto(nameField(container, "skills", 0), after);
  expect(current().skills).toEqual([newSkill(after, expected)]);
});

test.each([
  ["Schwimmen", "Heilkunde"],
  ["Schwimmen", "Kochen"],
  ["Schwimmen", ""],
  ["Schwimmen", "Schwimmen im Meer"],
  ["Kochen", "Heilkunde"],
  ["", "Heilkunde"],
])("an attribute the player chose stays when %p is renamed to %p", (before, after) => {
  const { container, current } = renderLive(SheetSkills, "de", { skills: [newSkill(before, "WIL")] });
  typeInto(nameField(container, "skills", 0), after);
  expect(current().skills).toEqual([newSkill(after, "WIL")]);
});

test.each([
  ["de", "Adlerauge", "2"],
  ["de", "Eagle Eye", "2"],
  ["de", "Willensstark", ""],
  ["de", "Katzengleich", "variabel"],
  ["en", "Katzengleich", "variable"],
  ["de", "Adleraug", ""],
] as const)("a new heroic ability named by a reader of %s as %s costs %p", (language, name, wpCost) => {
  const { container, current } = renderLive(SheetAbilities, language, { abilities: [heroicNamed("")] });
  typeInto(nameField(container, "abilities", 0), name);
  expect(current().abilities).toEqual([heroicNamed(name, wpCost)]);
});

test.each([
  ["Adlerauge", "2", "Meuchler", "3"],
  ["Adlerauge", "2", "Willensstark", ""],
  ["Willensstark", "", "Adlerauge", "2"],
  ["Katzengleich", "variabel", "Adlerauge", "2"],
  ["Katzengleich", "variable", "Adlerauge", "2"],
  ["Katzengleich", "variable", "Eigenes", ""],
  ["Adlerauge", "2", "Adlerauge (nachts)", "2"],
  ["Adlerauge", "5", "Meuchler", "5"],
  ["Adlerauge", "5", "", "5"],
  ["Willensstark", "1", "Meuchler", "1"],
  ["", "je nach Ziel", "Meuchler", "je nach Ziel"],
] as const)("a heroic ability renamed from %p (%p) to %p costs %p", (before, wpCost, after, expected) => {
  const { container, current } = renderLive(SheetAbilities, "de", { abilities: [heroicNamed(before, wpCost)] });
  typeInto(nameField(container, "abilities", 0), after);
  expect(current().abilities).toEqual([heroicNamed(after, expected)]);
});

test("an innate ability with a heroic ability's name keeps its kind and its empty cost", () => {
  const { container, current } = renderLive(SheetAbilities, "de", { abilities: [{ name: "", kind: "innate", wpCost: "" }] });
  typeInto(nameField(container, "abilities", 0), "Adlerauge");
  expect(current().abilities).toEqual([{ name: "Adlerauge", kind: "innate", wpCost: "" }]);
});

test("a name already used in another row still fills when it is typed", () => {
  const { container, current } = renderLive(SheetSkills, "de", { skills: [newSkill("Schwimmen", "AGL"), newSkill("")] });
  typeInto(nameField(container, "skills", 1), "Schwimmen");
  expect(current().skills[1]).toEqual(newSkill("Schwimmen", "AGL"));
});
