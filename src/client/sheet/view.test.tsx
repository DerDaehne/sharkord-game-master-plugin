import "../test-dom";
import { afterEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { Character, Skill } from "../../contract";
import { en } from "../../texts/en";
import { sampleCharacter } from "../sample-character";
import { installSdkMock, resetUserData, setUserData } from "../sdk-mock";
import { englishIn, shownTexts } from "../text-sweep";

// The view reads the user's language through the SDK, which only exists in the running client.
installSdkMock();
const { SheetView, abilityCost, groupSkills } = await import("./view");
const { meterWidth } = await import("./controls");
const { createRoot } = await import("react-dom/client");
let roots: Root[] = [];

afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = "";
  resetUserData();
});

function render(character: Character): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(<SheetView character={character} />));
  return container;
}

const skill = (name: string, value: number, more: Partial<Skill> = {}): Skill => ({ name, attribute: "AGL", value, trained: false, advancement: false, ...more });
// Two core skills, one of them by its German name, a weapon skill, and two the catalog does not know, mixed so a sort by name would show.
const mixedSkills: Skill[] = [
  skill("Heimlichkeit", 14, { trained: true }),
  skill("Juggling", 9),
  skill("Bows", 13, { trained: true, advancement: true }),
  skill("Awareness", 12, { attribute: "INT", advancement: true }),
  skill("Fire breathing", 4, { attribute: "CON" }),
];

const sectionNamed = (scope: ParentNode, title: string) =>
  Array.from(scope.querySelectorAll("section")).find((section) => section.querySelector("h2")?.textContent === title);
const textsOf = (scope: ParentNode | undefined, selector: string) => Array.from(scope?.querySelectorAll(selector) ?? [], (element) => element.textContent);
/** What follows a sub-heading: its rows' texts, or the text of the paragraph that stands in for them. */
function underSubheading(section: Element | undefined, title: string) {
  const heading = Array.from(section?.querySelectorAll("h3") ?? []).find((candidate) => candidate.textContent === title);
  return heading?.nextElementSibling ?? undefined;
}
function skillRows(section: Element | undefined, group: string) {
  const list = underSubheading(section, group);
  if (list?.tagName === "P") return list.textContent;
  return Array.from(list?.children ?? [], (row) => {
    const [dot, name, attribute, value, mark] = Array.from(row.children);
    return {
      index: row.getAttribute("data-skill-index"),
      dot: [dot!.querySelectorAll('[aria-hidden="true"].bg-primary').length, dot!.textContent],
      name: [name!.textContent, name!.getAttribute("title")],
      attribute: attribute!.textContent,
      value: value!.textContent,
      mark: [mark!.querySelector('[aria-hidden="true"]')?.textContent ?? "", mark!.querySelector(".sr-only")?.textContent ?? ""],
    };
  });
}

test("the view has no field, five named sections in reading order and the two-column flow", () => {
  const view = render(sampleCharacter());
  const flow = view.firstElementChild as HTMLElement;
  const sections = Array.from(flow.children) as HTMLElement[];

  expect(view.querySelectorAll("input, select, textarea, button").length).toBe(0);
  expect(sections.map((section) => [section.tagName, section.querySelector("h2")?.textContent])).toEqual([
    ["SECTION", "Stats"],
    ["SECTION", "Skills"],
    ["SECTION", "Abilities"],
    ["SECTION", "Gear"],
    ["SECTION", "Notes"],
  ]);
  expect(sections.map((section) => section.getAttribute("aria-labelledby") === section.querySelector("h2")!.id && section.querySelector("h2")!.id !== "")).toEqual([true, true, true, true, true]);
  expect([flow.style.columns, flow.style.columnGap]).toEqual(["30rem 2", "24px"]);
  expect(sections.map((section) => [section.style.breakInside, section.style.marginBottom])).toEqual(Array(5).fill(["avoid", "24px"]));
  const all = Array.from(view.querySelectorAll<HTMLElement>("*"));
  expect([all.filter((element) => element.style.order !== "").length, all.filter((element) => element.hasAttribute("tabindex")).length]).toEqual([0, 0]);
});

test("stats show six tiles with value and bound condition, the pools with meters, and movement with damage bonuses", () => {
  const stats = sectionNamed(render(sampleCharacter()), "Stats")!;
  const tiles = Array.from(stats.querySelector(".rounded-md")!.parentElement!.children, (tile) => [
    ...Array.from(tile.children, (part) => part.textContent),
    tile.querySelectorAll(".bg-destructive").length,
  ]);
  const meters = Array.from(stats.querySelectorAll('[role="meter"]'), (meter) => [
    ...["aria-label", "aria-valuemin", "aria-valuemax", "aria-valuenow"].map((name) => meter.getAttribute(name)),
    (meter.firstElementChild as HTMLElement).style.width,
  ]);

  expect(tiles).toEqual([
    ["STR", "12", "Exhausted not active", 0],
    ["CON", "14", "Sickly not active", 0],
    ["AGL", "15", "Dazed active", 1],
    ["INT", "10", "Angry not active", 0],
    ["WIL", "11", "Scared not active", 0],
    ["CHA", "8", "Disheartened not active", 0],
  ]);
  expect(textsOf(stats, ".bg-destructive")).toEqual(["Dazed"]);
  expect(meters).toEqual([
    ["Hit points", "0", "14", "9", "64.29%"],
    ["Willpower points", "0", "11", "11", "100%"],
  ]);
  expect(Array.from(stats.querySelectorAll('[role="meter"]'), (meter) => meter.previousElementSibling?.textContent)).toEqual(["Hit points9 / 14", "Willpower points11 / 11"]);
  expect(stats.querySelector("p")?.textContent).toBe("Movement 10 · Damage bonus STR — · AGL +d4");
});

test("the numbers that line up are tabular and sized inline, as the host's CSS may lack those classes", () => {
  const stats = sectionNamed(render(sampleCharacter()), "Stats")!;
  const value = stats.querySelector(".rounded-md")!.children[1] as HTMLElement;
  const pool = stats.querySelector('[role="meter"]')!.previousElementSibling!.lastElementChild as HTMLElement;
  expect([value.style.fontSize, value.style.fontVariantNumeric, pool.style.fontSize, pool.style.fontVariantNumeric]).toEqual(["24px", "tabular-nums", "20px", "tabular-nums"]);
});

test.each([
  [{ current: 9, max: 14 }, "64.29%"],
  [{ current: 1, max: 3 }, "33.33%"],
  [{ current: 2, max: 3 }, "66.67%"],
  [{ current: 11, max: 11 }, "100%"],
  [{ current: 0, max: 5 }, "0%"],
  [{ current: 7, max: 5 }, "100%"],
  [{ current: -1, max: 5 }, "0%"],
])("a pool of %p fills %s of its meter", (pool, width) => {
  expect(meterWidth(pool)).toBe(width);
});

test("both damage bonuses read as a dash for none and as a die with a plus otherwise", () => {
  const stats = sectionNamed(render(sampleCharacter({ damageBonus: { STR: "d6", AGL: "none" } })), "Stats")!;
  expect(stats.querySelector("p")?.textContent).toBe("Movement 10 · Damage bonus STR +d6 · AGL —");
});

test("skills group by the catalog in either language, keep the stored order and their list index, and an empty group says None", () => {
  const skills = sectionNamed(render(sampleCharacter({ skills: mixedSkills })), "Skills")!;

  expect(skills.querySelector("p")?.textContent).toBe("● trained · ◆ marked for advancement");
  expect(textsOf(skills, "h3")).toEqual(["Core skills", "Weapon skills", "Secondary skills"]);
  expect(skillRows(skills, "Core skills")).toEqual([
    { index: "0", dot: [1, "trained"], name: ["Heimlichkeit", "Heimlichkeit"], attribute: "AGL", value: "14", mark: ["", ""] },
    { index: "3", dot: [0, ""], name: ["Awareness", "Awareness"], attribute: "INT", value: "12", mark: ["◆", "marked for advancement"] },
  ]);
  expect(skillRows(skills, "Weapon skills")).toEqual([
    { index: "2", dot: [1, "trained"], name: ["Bows", "Bows"], attribute: "AGL", value: "13", mark: ["◆", "marked for advancement"] },
  ]);
  expect(skillRows(skills, "Secondary skills")).toEqual([
    { index: "1", dot: [0, ""], name: ["Juggling", "Juggling"], attribute: "AGL", value: "9", mark: ["", ""] },
    { index: "4", dot: [0, ""], name: ["Fire breathing", "Fire breathing"], attribute: "CON", value: "4", mark: ["", ""] },
  ]);

  const coreOnly = sectionNamed(render(sampleCharacter({ skills: [skill("Sneaking", 14)] })), "Skills")!;
  expect([skillRows(coreOnly, "Weapon skills"), skillRows(coreOnly, "Secondary skills")]).toEqual(["None", "None"]);
});

test("grouping is a pure function of the names, so a German name lands where its English one does", () => {
  const groups = groupSkills([skill("Bögen", 1), skill("Bows", 2), skill("bows", 3), skill("Bogen", 4)]);
  expect([groups.core.length, groups.weapon.map(({ index }) => index), groups.secondary.map(({ index }) => index)]).toEqual([0, [0, 1, 2], [3]]);
});

test("a skill row lays out dot, name, attribute, value and mark in fixed columns, in columns of rows", () => {
  const skills = sectionNamed(render(sampleCharacter({ skills: mixedSkills })), "Skills")!;
  const list = underSubheading(skills, "Core skills") as HTMLElement;
  const row = list.firstElementChild as HTMLElement;
  const name = row.children[1] as HTMLElement;
  const value = row.children[3] as HTMLElement;
  const markers = Array.from(skills.querySelectorAll('[aria-hidden="true"]'), (element) => element.className);

  expect([list.style.gridTemplateColumns, list.style.columnGap]).toEqual(["repeat(auto-fill, minmax(min(100%, 15rem), 1fr))", "24px"]);
  // happy-dom cannot parse a border shorthand with a variable, so the line under the row goes unchecked here
  expect([row.style.gridTemplateColumns, row.style.padding, row.style.fontSize]).toEqual(["10px minmax(0, 1fr) 2.4rem 1.6rem 0.9rem", "5px 0px", "14px"]);
  expect([name.style.textOverflow, name.style.whiteSpace, value.style.textAlign, value.style.fontVariantNumeric]).toEqual(["ellipsis", "nowrap", "right", "tabular-nums"]);
  expect(markers.sort()).toEqual(["bg-primary", "bg-primary", "text-amber-500", "text-amber-500"]);
});

test.each([
  [" 3 ", "3 WP", false],
  ["12", "12 WP", false],
  ["03", "3 WP", false],
  ["", "passive", true],
  ["   ", "passive", true],
  ["0", "passive", true],
  ["00", "passive", true],
  ["variabel", "variabel", true],
  ["2 per round", "2 per round", true],
])("an ability costing %p reads %p", (wpCost, text, muted) => {
  expect(abilityCost(en, wpCost)).toEqual({ text, muted });
});

test("abilities sit under their kind with name, kind and cost, and an empty kind says None", () => {
  const abilities = sectionNamed(render(sampleCharacter()), "Abilities")!;
  const rows = (title: string) => Array.from(underSubheading(abilities, title)?.children ?? [], (row) => Array.from(row.querySelectorAll("span span, :scope > span:last-child"), (part) => part.textContent));

  expect(textsOf(abilities, "h3")).toEqual(["Innate abilities", "Heroic abilities"]);
  expect([rows("Innate abilities"), rows("Heroic abilities")]).toEqual([[["Night eyes", "Innate", "passive"]], [["Steady hand", "Heroic", "3 WP"]]]);

  const none = sectionNamed(render(sampleCharacter({ abilities: [] })), "Abilities")!;
  expect([underSubheading(none, "Innate abilities")?.textContent, underSubheading(none, "Heroic abilities")?.textContent]).toEqual(["None", "None"]);
});

test("gear shows the weapons as a table that scrolls sideways, armor and helmet, the inventory and the coins", () => {
  const gear = sectionNamed(render(sampleCharacter({ gear: [{ name: "Rope", quantity: 1 }, { name: "Torch", quantity: 3 }] })), "Gear")!;
  const table = gear.querySelector("table")!;

  expect((table.parentElement as HTMLElement).style.overflowX).toBe("auto");
  expect([textsOf(table, "thead th"), Array.from(table.querySelectorAll("th"), (header) => header.getAttribute("scope"))]).toEqual([
    ["Weapon", "Grip", "Range", "Damage", "Durability", "Features"],
    Array(6).fill("col"),
  ]);
  expect(textsOf(table, "tbody td")).toEqual(["Longbow", "2h", "100", "d12", "6", "Spare string"]);
  expect(textsOf(gear, "h3")).toEqual(["Weapons", "Inventory"]);
  expect(textsOf(gear, ":scope > p")).toEqual(["Armor: Leather vest (1) · Helmet: —", "Coins: 2 gold · 37 silver · 115 copper"]);
  expect(textsOf(underSubheading(gear, "Inventory"), ":scope > div")).toEqual(["Rope ×1", "Torch ×3"]);
});

test("notes show weakness and memento as a description list and keep the line breaks of the notes", () => {
  const notes = sectionNamed(render(sampleCharacter({ notes: "Owes the ferryman.\nFears deep water." })), "Notes")!;
  const text = notes.querySelector(":scope > p") as HTMLElement;

  expect(Array.from(notes.querySelectorAll("dl > *"), (part) => [part.tagName, part.textContent])).toEqual([
    ["DT", "Weakness"],
    ["DD", "Distrusts cities"],
    ["DT", "Memento"],
    ["DD", "Bone pendant"],
  ]);
  expect([text.textContent, text.style.whiteSpace]).toEqual(["Owes the ferryman.\nFears deep water.", "pre-wrap"]);
});

test("empty values read as a dash and empty lists as None", () => {
  const view = render(sampleCharacter({ weapons: [], armor: null, helmet: null, gear: [], weakness: "", memento: " ", notes: "" }));
  const gear = sectionNamed(view, "Gear")!;
  const notes = sectionNamed(view, "Notes")!;

  expect([gear.querySelector("table") === null, underSubheading(gear, "Weapons")?.textContent, underSubheading(gear, "Inventory")?.textContent]).toEqual([true, "None", "None"]);
  expect(textsOf(gear, ":scope > p")).toEqual(["None", "Armor: — · Helmet: —", "None", "Coins: 2 gold · 37 silver · 115 copper"]);
  expect([...textsOf(notes, "dd"), notes.querySelector(":scope > p")?.textContent]).toEqual(["—", "—", "—"]);

  const club = { name: "Club", grip: "1h", range: "", damage: "d8", durability: 4, features: " " } as const;
  expect(textsOf(sectionNamed(render(sampleCharacter({ weapons: [club] })), "Gear"), "tbody td")).toEqual(["Club", "1h", "—", "d8", "4", "—"]);
});

test("in German the view shows the rulebook's terms and the catalog's groups, and no English text", () => {
  setUserData({ language: "de" });
  const view = render(sampleCharacter({ skills: mixedSkills, conditions: { ...sampleCharacter().conditions, sickly: true } }));
  const stats = sectionNamed(view, "Werte")!;

  expect(textsOf(view, "h2")).toEqual(["Werte", "Fertigkeiten", "Fähigkeiten", "Ausrüstung", "Notizen"]);
  expect(textsOf(view, "h3")).toEqual(["Grundfertigkeiten", "Waffenfertigkeiten", "Sekundäre Fertigkeiten", "Angeborene Fähigkeiten", "Heroische Talente", "Waffen", "Gepäck"]);
  expect(textsOf(stats, ".bg-destructive")).toEqual(["Kränkelnd", "Benommen"]);
  expect(Array.from(stats.querySelectorAll('[role="meter"]'), (meter) => meter.getAttribute("aria-label"))).toEqual(["Trefferpunkte", "Willenskraft"]);
  expect(stats.querySelector("p")?.textContent).toBe("Bewegung 10 · Schadensbonus STÄ — · GEW +d4");
  const core = skillRows(sectionNamed(view, "Fertigkeiten"), "Grundfertigkeiten");
  expect(Array.isArray(core) ? core.map((row) => row.name[0]) : core).toEqual(["Heimlichkeit", "Awareness"]);
  expect(textsOf(sectionNamed(view, "Ausrüstung"), ":scope > p")).toEqual(["Rüstung: Leather vest (1) · Helm: —", "Münzen: 2 Gold · 37 Silber · 115 Kupfer"]);
  expect(englishIn(shownTexts(view))).toEqual([]);
});

test("in German every empty list says Keine, and no English text", () => {
  setUserData({ language: "de" });
  const view = render(sampleCharacter({ skills: [], abilities: [], weapons: [], gear: [], armor: null, helmet: null, notes: "" }));
  const nones = Array.from(view.querySelectorAll("h3"), (heading) => heading.nextElementSibling?.textContent);

  expect(nones).toEqual(Array(7).fill("Keine"));
  expect(englishIn(shownTexts(view))).toEqual([]);
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : [join(dir, entry.name)]));
}

/** The classes in the tree that the host's ui sources do not hold, which the host's Tailwind would not generate. */
function classesMissingFromHost(root: Element): string[] {
  const uiDir = new URL("../../../.repos/sharkord/packages/ui/src", import.meta.url).pathname;
  if (!existsSync(uiDir)) throw new Error(`HOST_SOURCES_MISSING: ${uiDir} does not exist; run \`bun run setup\` to check out the pinned host sources`);
  const hostTokens = new Set(sourceFiles(uiDir).flatMap((path) => readFileSync(path, "utf8").split(/[\s'"`{}()]+/)));
  const classes = Array.from(root.querySelectorAll("[class]")).flatMap((element) => Array.from(element.classList));
  return [...new Set(classes)].filter((token) => !hostTokens.has(token));
}

test("every class in the view occurs in the host's ui sources, and a class they lack is found", () => {
  const view = render(sampleCharacter({ skills: mixedSkills }));
  const classes = new Set(Array.from(view.querySelectorAll("[class]")).flatMap((element) => Array.from(element.classList)));
  expect(["bg-destructive", "bg-primary", "text-amber-500", "sr-only", "rounded-md", "text-muted-foreground"].filter((token) => !classes.has(token))).toEqual([]);
  expect(classesMissingFromHost(view)).toEqual([]);

  const probe = document.createElement("span");
  probe.className = "text-2xl tabular-nums";
  view.firstElementChild!.append(probe);
  expect(classesMissingFromHost(view)).toEqual(["text-2xl", "tabular-nums"]);
});

test("the tiles stand three in a row, the section headings are 15 px semibold and the meter fills in the primary colour on the muted track", () => {
  const view = render(sampleCharacter());
  const stats = sectionNamed(view, "Stats")!;
  const tiles = stats.querySelector(".rounded-md")!.parentElement as HTMLElement;
  const meter = stats.querySelector('[role="meter"]') as HTMLElement;
  const fill = meter.firstElementChild as HTMLElement;

  expect([tiles.style.gridTemplateColumns, tiles.children.length]).toEqual(["repeat(3, minmax(0, 1fr))", 6]);
  expect(Array.from(view.querySelectorAll<HTMLElement>("h2"), (heading) => [heading.style.fontSize, heading.style.fontWeight])).toEqual(Array(5).fill(["15px", "600"]));
  expect([meter.style.height, meter.style.background, fill.style.background]).toEqual(["6px", "var(--muted)", "var(--primary)"]);
});

test("a cost in WP reads plain in the row, passive and a typed text read muted", () => {
  const abilities: Character["abilities"] = [
    { name: "Night eyes", kind: "innate", wpCost: "" },
    { name: "Steady hand", kind: "heroic", wpCost: "3" },
    { name: "Wild surge", kind: "heroic", wpCost: "variabel" },
  ];
  const section = sectionNamed(render(sampleCharacter({ abilities })), "Abilities")!;
  const costs = Array.from(section.querySelectorAll("h3 + div > div"), (row) => row.lastElementChild!).map((cost) => [cost.textContent, cost.classList.contains("text-muted-foreground")]);

  expect(costs).toEqual([
    ["passive", true],
    ["3 WP", false],
    ["variabel", true],
  ]);
});

test("an empty weapon name and damage read as a dash too", () => {
  const blank = { name: " ", grip: "2h", range: "", damage: "", durability: 0, features: "" } as const;
  expect(textsOf(sectionNamed(render(sampleCharacter({ weapons: [blank] })), "Gear"), "tbody td")).toEqual(["—", "2h", "—", "—", "0", "—"]);
});
