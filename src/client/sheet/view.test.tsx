import "../test-dom";
import { afterEach, describe, expect, jest, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { Character, Skill } from "../../contract";
import { en } from "../../texts/en";
import { sampleCharacter } from "../sample-character";
import { installSdkMock, installUiMock, resetUserData, setUserData } from "../sdk-mock";
import { englishIn, shownTexts } from "../text-sweep";

// The view reads the user's language through the SDK, which only exists in the running client;
// the section bar's buttons are the host's, drawn as plain elements.
installSdkMock();
installUiMock();
const { SheetView, IdentityLine, abilityCost, currentSection, groupSkills } = await import("./view");
const { meterWidth } = await import("./controls");
const { createRoot } = await import("react-dom/client");
let roots: Root[] = [];
const realMatchMedia = window.matchMedia;
const realResizeObserver = globalThis.ResizeObserver;

afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = "";
  resetUserData();
  window.matchMedia = realMatchMedia;
  globalThis.ResizeObserver = realResizeObserver;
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
    const [dot, name, attribute, value, mark] = Array.from(row.firstElementChild!.children);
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
  const flow = view.querySelector("section")!.parentElement!;
  const sections = Array.from(flow.children) as HTMLElement[];

  expect(view.querySelectorAll("input, select, textarea").length).toBe(0);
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
  expect([all.filter((element) => element.style.order !== "").length, all.filter((element) => element.hasAttribute("tabindex") && element.tagName !== "H2").length]).toEqual([0, 0]);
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

test("at 0 HP a line under the HP bar tells the death rolls, above 0 HP there is none", () => {
  const dying = render(sampleCharacter({ hp: { current: 0, max: 14 }, deathRolls: { successes: 1, failures: 0 } }));
  const healthy = render(sampleCharacter({ hp: { current: 1, max: 14 } }));
  const afterMeters = (view: HTMLElement) => Array.from(view.querySelectorAll('[role="meter"]'), (meter) => meter.nextElementSibling?.textContent);

  expect(afterMeters(dying)).toEqual(["Death rolls: 1/3 successes, 0/3 failures", undefined]);
  expect(afterMeters(healthy)).toEqual([undefined, undefined]);
  expect(healthy.textContent!.includes("Death rolls")).toBe(false);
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
  const row = list.firstElementChild!.firstElementChild as HTMLElement;
  const name = row.children[1] as HTMLElement;
  const value = row.children[3] as HTMLElement;
  const markers = Array.from(skills.querySelectorAll('[aria-hidden="true"]'), (element) => element.className);

  expect([list.style.gridTemplateColumns, list.style.columnGap]).toEqual(["repeat(auto-fill, minmax(min(100%, 15rem), 1fr))", "24px"]);
  // happy-dom cannot parse a border shorthand with a variable, so the line under the row goes unchecked here
  expect([row.style.gridTemplateColumns, row.style.padding, row.style.fontSize]).toEqual(["10px minmax(0, 1fr) 2.4rem 1.6rem 0.9rem", "5px 6px", "14px"]);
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
  ["99999999999999999999", "99999999999999999999", true],
])("an ability costing %p reads %p", (wpCost, text, muted) => {
  expect(abilityCost(en, wpCost)).toEqual({ text, muted });
});

test("abilities sit under their kind with name, kind and cost, and an empty kind says None", () => {
  const abilities = sectionNamed(render(sampleCharacter()), "Abilities")!;
  const rows = (title: string) => Array.from(underSubheading(abilities, title)?.children ?? [], (row) => Array.from(row.querySelectorAll("span span, button > span:last-child"), (part) => part.textContent));

  expect(textsOf(abilities, "h3")).toEqual(["Innate abilities", "Heroic abilities"]);
  expect([rows("Innate abilities"), rows("Heroic abilities")]).toEqual([[["Night eyes", "Innate", "passive"]], [["Steady hand", "Heroic", "3 WP"]]]);

  const none = sectionNamed(render(sampleCharacter({ abilities: [] })), "Abilities")!;
  expect([underSubheading(none, "Innate abilities")?.textContent, underSubheading(none, "Heroic abilities")?.textContent]).toEqual(["None", "None"]);
});

test("a heroic ability that asks for something shows that in place of its kind, in the reader's words and with room to wrap", () => {
  const abilities: Character["abilities"] = [
    { name: "Tierbegleiter", kind: "heroic", wpCost: "3" },
    { name: "Battle Cry", kind: "heroic", wpCost: "3" },
    { name: "Steady hand", kind: "heroic", wpCost: "3" },
    { name: "Companion", kind: "innate", wpCost: "" },
  ];
  const section = sectionNamed(render(sampleCharacter({ abilities })), "Abilities")!;
  const notes = Array.from(section.querySelectorAll<HTMLElement>("button .text-xs"));

  expect(notes.map((note) => note.textContent)).toEqual(["Innate", "Hunting & Fishing 12", "Heroic", "Heroic"]);
  expect([notes[1]!.classList.contains("text-muted-foreground"), notes[1]!.closest("button")!.style.whiteSpace, notes[1]!.parentElement!.style.minWidth]).toEqual([true, "normal", "0"]);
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

test("in German the read view tells the death rolls at 0 HP, and no English text", () => {
  setUserData({ language: "de" });
  const view = render(sampleCharacter({ hp: { current: 0, max: 14 }, deathRolls: { successes: 1, failures: 0 } }));

  expect(view.querySelector('[role="meter"]')?.nextElementSibling?.textContent).toBe("Todeswürfe: 1/3 Erfolge, 0/3 Fehlschläge");
  expect(englishIn(shownTexts(view))).toEqual([]);
});

test("in German every empty list says Keine, and no English text", () => {
  setUserData({ language: "de" });
  const view = render(sampleCharacter({ skills: [], abilities: [], weapons: [], gear: [], armor: null, helmet: null, notes: "" }));
  const nones = Array.from(view.querySelectorAll("h3"), (heading) => heading.nextElementSibling?.textContent);

  expect(nones).toEqual(Array(7).fill("Keine"));
  expect(englishIn(shownTexts(view))).toEqual([]);
});

test.each([
  [{ kin: "Human", profession: "Hunter", age: "adult" }, ["Human · Hunter · adult"]],
  [{ kin: "", profession: "Hunter", age: "" }, ["Hunter"]],
  [{ kin: "Elf", profession: " ", age: "old" }, ["Elf · old"]],
  [{ kin: "", profession: "", age: "" }, []],
])("kin, profession and age %p read as %p, the empty ones left out", (parts, lines) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(<IdentityLine character={sampleCharacter(parts)} />));
  expect(textsOf(container, "p")).toEqual(lines);
});

const BAR_HEIGHT = 46;
/** Where the scroll container sits in the window, so content and window coordinates differ. */
const SCROLLER_TOP = 50;
type Layout = { sections: [number, number][]; clientHeight: number; scrollHeight: number };
// Sections as [top, bottom] in the container's content; in two columns Abilities, Gear and Notes start at the top again.
const ONE_COLUMN: Layout = { sections: [[0, 600], [600, 1400], [1400, 1800], [1800, 2400], [2400, 2700]], clientHeight: 700, scrollHeight: 2700 };
const TWO_COLUMNS: Layout = { sections: [[0, 600], [600, 1400], [0, 300], [300, 700], [700, 900]], clientHeight: 700, scrollHeight: 1400 };

const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const realGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
const scrollendSupport = Object.getOwnPropertyDescriptor(globalThis, "onscrollend")!;
const realRequestAnimationFrame = globalThis.requestAnimationFrame;
const realCancelAnimationFrame = globalThis.cancelAnimationFrame;
afterEach(() => {
  HTMLElement.prototype.getBoundingClientRect = realGetBoundingClientRect;
  Object.defineProperty(globalThis, "onscrollend", scrollendSupport);
  globalThis.requestAnimationFrame = realRequestAnimationFrame;
  globalThis.cancelAnimationFrame = realCancelAnimationFrame;
  jest.useRealTimers();
});

/** The view with its section bar in a scroll container of its own; happy-dom lays nothing out, so the layout is given before the bar mounts. */
function renderInScroller(layout: Layout, startTop = 0) {
  const scroller = document.createElement("div");
  document.body.append(scroller);
  const scrolls: ScrollToOptions[] = [];
  scroller.scrollTo = ((options: ScrollToOptions) => void scrolls.push(options)) as typeof scroller.scrollTo;
  const listenerOptions: Record<string, unknown> = {};
  const addEventListener = scroller.addEventListener.bind(scroller);
  scroller.addEventListener = ((type: string, listener: EventListener, options?: unknown) => {
    listenerOptions[type] = options;
    addEventListener(type, listener, options as AddEventListenerOptions);
  }) as typeof scroller.addEventListener;
  Object.defineProperty(scroller, "clientHeight", { value: layout.clientHeight });
  Object.defineProperty(scroller, "scrollHeight", { value: layout.scrollHeight });
  scroller.scrollTop = startTop;
  const geometry = { reads: 0 };
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const laidOut = layoutRect(this, scroller, layout);
    if (laidOut) geometry.reads++;
    return laidOut ?? realGetBoundingClientRect.call(this);
  };
  const root = createRoot(scroller);
  roots.push(root);
  act(() => root.render(<SheetView character={sampleCharacter()} sectionBar={{ current: scroller }} />));
  const unmount = () => {
    act(() => root.unmount());
    roots = roots.filter((candidate) => candidate !== root);
  };
  return { scroller, nav: scroller.querySelector("nav")!, scrolls, listenerOptions, geometry, unmount };
}

/** Where the layout puts the scroller, its bar and the flow's sections, in window coordinates. */
function layoutRect(element: HTMLElement, scroller: HTMLElement, layout: Layout): DOMRect | undefined {
  if (element === scroller) return rect(SCROLLER_TOP, layout.clientHeight);
  if (element.tagName === "NAV" && element.parentElement === scroller) return rect(SCROLLER_TOP, BAR_HEIGHT);
  const flow = element.parentElement;
  if (element.tagName !== "SECTION" || flow?.parentElement?.previousElementSibling?.tagName !== "NAV") return undefined;
  const [top, bottom] = layout.sections[Array.from(flow.children).indexOf(element)]!;
  return rect(SCROLLER_TOP + top - scroller.scrollTop, bottom - top);
}

async function scrollTo(scroller: HTMLElement, top: number, event = "scroll") {
  scroller.scrollTop = top;
  await act(async () => {
    scroller.dispatchEvent(new Event(event));
    await nextFrame();
  });
}
const currentNames = (nav: Element) => textsOf(nav, '[aria-current="location"]');
async function pressSection(nav: Element, title: string) {
  const target = Array.from(nav.querySelectorAll("button")).find((button) => button.textContent === title)!;
  target.focus();
  await act(async () => target.click());
}

test("the section bar sits before the flow, not in it, sticks to the top edge to edge and names the five sections in order", async () => {
  const { scroller, nav } = renderInScroller(ONE_COLUMN);
  await scrollTo(scroller, 0);
  const flow = nav.nextElementSibling!.firstElementChild as HTMLElement;
  const buttons = Array.from(nav.querySelectorAll("button"));
  const style = (nav as HTMLElement).style;

  expect([nav.getAttribute("aria-label"), nav.parentElement === scroller, flow.style.columns, flow.contains(nav)]).toEqual(["Sections", true, "30rem 2", false]);
  expect([style.position, style.top, style.zIndex, style.background, style.overflowX]).toEqual(["sticky", "0px", "1", "var(--background)", "auto"]);
  expect([style.borderStyle, style.borderWidth, style.borderColor, style.padding, style.margin]).toEqual(["solid none", "1px", "var(--border)", "6px 16px", "0px -16px"]);
  expect(buttons.map((button) => [button.textContent, button.dataset.variant, button.getAttribute("aria-current")])).toEqual([
    ["Stats", "secondary", "location"],
    ["Skills", "ghost", null],
    ["Abilities", "ghost", null],
    ["Gear", "ghost", null],
    ["Notes", "ghost", null],
  ]);
  expect(textsOf(flow, "section > h2")).toEqual(textsOf(nav, "button"));
  expect(Array.from(flow.querySelectorAll("section > h2"), (heading) => heading.getAttribute("tabindex"))).toEqual(Array(5).fill("-1"));
});

test("the section bar does not shrink in the page's column, where its own scrolling would let it collapse", () => {
  const { nav } = renderInScroller(ONE_COLUMN);

  expect((nav as HTMLElement).style.flexShrink).toBe("0");
});

test("a jump scrolls its section smoothly to 8 px below the bar, focuses its heading and makes it current", async () => {
  const { scroller, nav, scrolls } = renderInScroller(ONE_COLUMN);
  await scrollTo(scroller, 700);
  const heading = Array.from(scroller.querySelectorAll("h2")).find((candidate) => candidate.textContent === "Abilities")!;
  const focusOptions: unknown[] = [];
  heading.focus = (options) => {
    focusOptions.push(options);
    HTMLElement.prototype.focus.call(heading, options);
  };
  await pressSection(nav, "Abilities");

  expect(scrolls).toEqual([{ top: 1400 - BAR_HEIGHT - 8, behavior: "smooth" }]);
  expect([document.activeElement === heading, focusOptions]).toEqual([true, [{ preventScroll: true }]]);
  expect(currentNames(nav)).toEqual(["Abilities"]);
});

test("with reduced motion a jump moves at once instead of smoothly", async () => {
  window.matchMedia = ((query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" })) as typeof window.matchMedia;
  const { nav, scrolls } = renderInScroller(ONE_COLUMN);
  await pressSection(nav, "Gear");
  expect(scrolls).toEqual([{ top: 1800 - BAR_HEIGHT - 8, behavior: "auto" }]);
});

test("while scrolling, the current section is the first one not scrolled past, and at the end the last, in one column and in two", async () => {
  const oneColumn = renderInScroller(ONE_COLUMN);
  const seen: string[][] = [];
  for (const top of [0, 529, 530, 700, 2000]) {
    await scrollTo(oneColumn.scroller, top);
    seen.push(currentNames(oneColumn.nav));
  }
  const twoColumns = renderInScroller(TWO_COLUMNS);
  await scrollTo(twoColumns.scroller, 0);

  expect(seen).toEqual([["Stats"], ["Stats"], ["Skills"], ["Skills"], ["Notes"]]);
  expect(currentNames(twoColumns.nav)).toEqual(["Stats"]);
});

test("during a jump and where it comes to rest the jumped-to section stays current, until the user scrolls on", async () => {
  const { scroller, nav } = renderInScroller(TWO_COLUMNS);
  await scrollTo(scroller, 0);
  await pressSection(nav, "Gear");
  const seen: string[][] = [];
  for (const top of [80, 160, 246]) {
    await scrollTo(scroller, top);
    seen.push(currentNames(nav));
  }
  await scrollTo(scroller, 246, "scrollend");
  seen.push(currentNames(nav));
  await scrollTo(scroller, 246);
  seen.push(currentNames(nav));
  await scrollTo(scroller, 650);

  // the rule alone names Stats at 246: its end is 354 px below the top
  expect(seen).toEqual(Array(5).fill(["Gear"]));
  expect(currentNames(nav)).toEqual(["Skills"]);
});

test("where the browser has no scrollend, a jump comes to rest only 100 ms after its last scroll event", async () => {
  withoutScrollend();
  const { scroller, nav } = renderInScroller(TWO_COLUMNS);
  await pressSection(nav, "Notes");
  const seen: string[][] = [];
  // the jump's own events, 30 ms apart, the last one more than 100 ms after the click
  for (const top of [100, 200, 300, 500]) {
    await act(() => Bun.sleep(30));
    await scrollTo(scroller, top);
    seen.push(currentNames(nav));
  }
  await act(() => Bun.sleep(150));
  await scrollTo(scroller, 500);
  seen.push(currentNames(nav));
  await scrollTo(scroller, 650);

  // the rule alone names Stats at each of those positions
  expect(seen).toEqual(Array(5).fill(["Notes"]));
  expect(currentNames(nav)).toEqual(["Skills"]);
});

/** Takes the browser's scrollend support away until the test ends. */
function withoutScrollend() {
  delete (globalThis as { onscrollend?: unknown }).onscrollend;
  expect("onscrollend" in window).toBe(false);
}

/** Animation frames that run only when the test says so, counted while they wait. */
function manualFrames() {
  let queue = new Map<number, FrameRequestCallback>();
  let next = 1;
  globalThis.requestAnimationFrame = (callback) => {
    queue.set(next, callback);
    return next++;
  };
  globalThis.cancelAnimationFrame = (id) => void queue.delete(id);
  const run = () => {
    const due = queue;
    queue = new Map();
    due.forEach((callback) => callback(0));
  };
  return { run, pending: () => queue.size };
}

/** A scroll event at a position, then the frame that follows it. */
function scrollThenFrame(scroller: HTMLElement, frames: { run: () => void }, top: number, event = "scroll") {
  scroller.scrollTop = top;
  act(() => {
    scroller.dispatchEvent(new Event(event));
    frames.run();
  });
}
const advance = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

describe("the section bar on slow frames, short jumps and its own upkeep", () => {
  test("on slow frames a jump keeps its section current through every frame until scrollend, and the next scroll follows the rule", async () => {
    expect("onscrollend" in window).toBe(true);
    jest.useFakeTimers();
    const frames = manualFrames();
    const { scroller, nav } = renderInScroller(ONE_COLUMN);
    await pressSection(nav, "Abilities");
    const seen: string[][] = [];
    for (const top of [300, 700, 1100, 1346]) {
      advance(150);
      scrollThenFrame(scroller, frames, top);
      seen.push(currentNames(nav));
    }
    advance(150);
    scrollThenFrame(scroller, frames, 1346, "scrollend");
    seen.push(currentNames(nav));
    scrollThenFrame(scroller, frames, 700);

    // the rule alone names Stats at 300 and Skills at 700 and 1100
    expect(seen).toEqual(Array(5).fill(["Abilities"]));
    expect(currentNames(nav)).toEqual(["Skills"]);
  });

  test("where scrollend does not come, a jump comes to rest 1500 ms after its last scroll event, not 1499", async () => {
    jest.useFakeTimers();
    const frames = manualFrames();
    const { scroller, nav } = renderInScroller(ONE_COLUMN);
    await pressSection(nav, "Abilities");
    scrollThenFrame(scroller, frames, 300);
    advance(150);
    scrollThenFrame(scroller, frames, 700);
    advance(1499);
    scrollThenFrame(scroller, frames, 1100);
    const held = currentNames(nav);
    advance(1500);
    scrollThenFrame(scroller, frames, 700);

    expect([held, currentNames(nav)]).toEqual([["Abilities"], ["Skills"]]);
  });

  test.each([
    ["to the place the container is at", 1346, "Abilities"],
    ["to the last section from the end of the scroll range, which holds the target back", 2000, "Notes"],
    ["to the first section from the start, which holds the target back", 0, "Stats"],
  ])("a jump %s is at rest at once: a scroll 50 ms later follows the rule", async (_, startTop, title) => {
    jest.useFakeTimers();
    const frames = manualFrames();
    const { scroller, nav, scrolls } = renderInScroller(ONE_COLUMN);
    scrollThenFrame(scroller, frames, startTop);
    await pressSection(nav, title);
    advance(50);
    scrollThenFrame(scroller, frames, 700);

    expect([scrolls.length, currentNames(nav)]).toEqual([1, ["Skills"]]);
  });

  test("a jump that moves at once keeps its section at its own scroll event, and the next scroll follows the rule", async () => {
    jest.useFakeTimers();
    const frames = manualFrames();
    const { scroller, nav } = renderInScroller(TWO_COLUMNS);
    scroller.scrollTo = ((options: ScrollToOptions) => void (scroller.scrollTop = options.top!)) as typeof scroller.scrollTo;
    await pressSection(nav, "Gear");
    scrollThenFrame(scroller, frames, 246);
    const landed = currentNames(nav);
    scrollThenFrame(scroller, frames, 650);

    // the rule alone names Stats at 246
    expect([landed, currentNames(nav)]).toEqual([["Gear"], ["Skills"]]);
  });

  test.each([
    ["1 px is a flight, which keeps its section on the way", 245, 245.5, "Gear"],
    ["0.75 px is none: the next scroll follows the rule", 245.25, 650, "Skills"],
  ])("a jump of %s", async (_, startTop, nextTop, section) => {
    jest.useFakeTimers();
    const frames = manualFrames();
    const { scroller, nav } = renderInScroller(TWO_COLUMNS);
    scrollThenFrame(scroller, frames, startTop);
    expect([scroller.scrollTop, currentNames(nav)]).toEqual([startTop, ["Stats"]]);
    // its target is 246
    await pressSection(nav, "Gear");
    scrollThenFrame(scroller, frames, nextTop);

    expect(currentNames(nav)).toEqual([section]);
  });

  test("a bar mounted in a container already scrolled shows the section there without a scroll event", () => {
    const { nav } = renderInScroller(ONE_COLUMN, 700);

    expect(currentNames(nav)).toEqual(["Skills"]);
  });

  test("the bar listens to scrolling passively and reads the layout once a frame, however many events the frame has", () => {
    const frames = manualFrames();
    const { scroller, listenerOptions, geometry } = renderInScroller(ONE_COLUMN);
    frames.run();
    geometry.reads = 0;
    scrollThenFrame(scroller, frames, 700);
    const oneEvent = geometry.reads;
    geometry.reads = 0;
    for (const top of [800, 900, 1000]) {
      scroller.scrollTop = top;
      scroller.dispatchEvent(new Event("scroll"));
    }
    const beforeFrame = [geometry.reads, frames.pending()];
    act(() => frames.run());

    expect([(listenerOptions.scroll as AddEventListenerOptions | undefined)?.passive, oneEvent > 0, beforeFrame, geometry.reads]).toEqual([true, true, [0, 1], oneEvent]);
  });

  test("once the bar is gone, a scroll reads no layout, asks for no frame and no timer of the bar runs", async () => {
    jest.useFakeTimers();
    const frames = manualFrames();
    const { scroller, nav, geometry, unmount } = renderInScroller(ONE_COLUMN);
    await pressSection(nav, "Abilities");
    scrollThenFrame(scroller, frames, 300);
    const timersDuringJump = jest.getTimerCount();
    unmount();
    const timersAfter = jest.getTimerCount();
    geometry.reads = 0;
    scroller.scrollTop = 700;
    scroller.dispatchEvent(new Event("scroll"));

    expect([timersDuringJump, timersAfter, frames.pending(), geometry.reads]).toEqual([1, 0, 0, 0]);
  });

  test("the bar's buttons are the small size", () => {
    const { nav } = renderInScroller(ONE_COLUMN);

    expect(Array.from(nav.querySelectorAll("button"), (button) => button.dataset.size)).toEqual(Array(5).fill("sm"));
  });
});

/** A ResizeObserver that reports when the test says so, every element at this width. */
function manualResizeObserver(width = 0) {
  const reports: (() => void)[] = [];
  globalThis.ResizeObserver = class {
    constructor(report: ResizeObserverCallback) {
      reports.push(() => report([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver));
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  return () => act(() => reports.forEach((report) => report()));
}

test("the bar keeps keyboard focus below itself by the container's scroll padding, and takes it back when it goes", () => {
  const resize = manualResizeObserver();
  const { scroller } = renderInScroller(ONE_COLUMN);
  resize();
  const withBar = scroller.style.scrollPaddingTop;
  act(() => roots.at(-1)!.unmount());
  expect([withBar, scroller.style.scrollPaddingTop]).toEqual([`${BAR_HEIGHT + 8}px`, ""]);
});

test.each([
  ["in one column at the top", 0, 0, ONE_COLUMN],
  ["in one column with Stats ending 71 px down, past bar and margin", 529, 0, ONE_COLUMN],
  ["in one column with Stats ending 70 px down", 530, 1, ONE_COLUMN],
  ["in one column with Stats scrolled past", 700, 1, ONE_COLUMN],
  ["in one column 2 px before the end", 1998, 3, ONE_COLUMN],
  ["in one column 1 px before the end", 1999, 4, ONE_COLUMN],
  ["in two columns at the top", 0, 0, TWO_COLUMNS],
  ["in two columns at the end", 700, 4, TWO_COLUMNS],
  ["on a page without a scroll range", 0, 0, { ...ONE_COLUMN, clientHeight: 2700 }],
] as const)("the current section %s, at scrollTop %p, is index %p", (_, scrollTop, index, layout) => {
  const sections = layout.sections.map(([top, bottom]) => ({ top, bottom }));
  expect(currentSection(sections, { scrollTop, clientHeight: layout.clientHeight, scrollHeight: layout.scrollHeight }, BAR_HEIGHT)).toBe(index);
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : [join(dir, entry.name)]));
}

/** The classes in the tree that the host's ui sources do not hold, which the host's Tailwind would not generate. */
function classesMissingFromHost(root: Element): string[] {
  const uiDir = join(import.meta.dir, "../../../.repos/sharkord/packages/ui/src");
  if (!existsSync(uiDir)) throw new Error(`HOST_SOURCES_MISSING: ${uiDir} does not exist; run \`bun run setup\` to check out the pinned host sources`);
  const hostTokens = new Set(sourceFiles(uiDir).flatMap((path) => readFileSync(path, "utf8").split(/[\s'"`{}()]+/)));
  const classes = Array.from(root.querySelectorAll("[class]")).flatMap((element) => Array.from(element.classList));
  return [...new Set(classes)].filter((token) => !hostTokens.has(token));
}

test("every class in the view occurs in the host's ui sources, and a class they lack is found", () => {
  const view = render(sampleCharacter({ skills: mixedSkills, hp: { current: 0, max: 14 } }));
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
  const costs = Array.from(section.querySelectorAll("h3 + div > div > button"), (row) => row.lastElementChild!).map((cost) => [cost.textContent, cost.classList.contains("text-muted-foreground")]);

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
