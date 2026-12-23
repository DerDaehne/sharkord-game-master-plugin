import "./test-dom";
import { ChannelType, PluginSlot } from "@sharkord/plugin-sdk";
import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import manifest from "../../manifest.json";
import { CHECK_ROLL_COMPONENT, type CharacterPatch, type CharacterView, type GameMasterContract } from "../contract";
import type { CheckOutcome, CheckResult } from "../dice/check";
import { en } from "../texts/en";
import { withPatch } from "./character-list";
import { sampleCharacter } from "./sample-character";
import { saveBarInsetIn, stageSaveBar } from "./save-bar-stage";
import { installSdkMock, installUiMock, sdk, ui } from "./sdk-mock";
import { VOICE_SHEET_WIDTH } from "./voice-sheet-open";

// The slot runs on the real store with a stand-in SDK and plain-element ui components.
installSdkMock();
installUiMock();

const { createRoot } = await import("react-dom/client");
const { VoiceSheet } = await import("./voice-sheet");
const { dropNotes } = await import("./voice/notes-draft");
const { commitPool, SegmentedChoice, wpCostOf } = await import("./sheet/controls");
const { DragonbanePage } = await import("./dragonbane-page");
const { components, messageComponents, pages } = await import("./index");
const { CheckRoll } = await import("./dice-roll");

// Written out, not taken from the component: a user's bound key is stored under this id.
const HOTKEY_ID = "toggle-character-sheet";

const asta = sampleCharacter({ active: true });
const brann = sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000002", name: "Brann", active: false });
const GENERAL = { id: 1, name: "General", type: ChannelType.TEXT };
const GENERAL_VOICE = { id: 2, name: "General Voice", type: ChannelType.VOICE };
const NO_WRITE = "ROLL_NO_WRITE: You cannot write in this channel. Open a channel you can write in and roll again.";

let roots: Root[] = [];
let container: HTMLElement;
let restoreStage: (() => void) | undefined;

beforeEach(() => {
  localStorage.clear();
  sdk.ownUserId = 7;
  sdk.calls = [];
  sdk.payloads = [];
  sdk.answers = {};
  sdk.currentVoiceChannelId = undefined;
  sdk.openedPages = [];
  sdk.hotkeys = {};
  sdk.hotkeysEnabled = false;
  sdk.selectedChannelId = GENERAL.id;
  sdk.channels = [GENERAL, GENERAL_VOICE];
  ui.sheetModal = undefined;
  ui.sheetInteractOutside = undefined;
  ui.sheetEscape = undefined;
  ui.sheetClose = undefined;
  ui.sheetWidth = undefined;
  ui.openAutoFocus = undefined;
  ui.closeAutoFocus = undefined;
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  restoreStage?.();
  restoreStage = undefined;
  setSystemTime();
  document.body.innerHTML = "";
});

function render(element: ReactNode, into = container) {
  const root = createRoot(into);
  roots.push(root);
  act(() => root.render(element));
}

async function mount(characters: CharacterView[], { open = true } = {}) {
  render(<VoiceSheet />);
  await act(async () => sdk.resolveList(characters));
  if (open) await click(toggleButton());
}

/** opens the sheet while char.listMine is still pending */
async function openWhileLoading() {
  render(<VoiceSheet />);
  await click(toggleButton());
}

const tabList = () => sheet()?.querySelector('[role="tablist"]') ?? null;
const tabs = () => Array.from(tabList()?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
const tab = (name: string) => tabs().find((candidate) => candidate.textContent === name);
const chosenTab = () => tabs().filter((candidate) => candidate.getAttribute("aria-selected") === "true").map((candidate) => candidate.textContent).join();
const panel = () => sheet()?.querySelector<HTMLElement>('[role="tabpanel"]') ?? undefined;
const toggleButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="Character sheet"]') ?? undefined;
const sheet = () => container.querySelector<HTMLElement>("[data-sheet]") ?? undefined;
const isOpen = () => sheet() !== undefined;
const named = (name: string) => sheet()?.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`) ?? undefined;
const labelled = (text: string, scope: ParentNode = sheet()!) => {
  const label = Array.from(scope.querySelectorAll("label")).find((candidate) => candidate.textContent === text);
  return label ? (document.getElementById(label.htmlFor) as HTMLInputElement & HTMLSelectElement) : undefined;
};
const headings = () => Array.from(sheet()?.querySelectorAll("h2") ?? []).map((heading) => heading.textContent);
const title = () => headings()[0];
const reading = (pool: "HP" | "WP") =>
  Array.from(sheet()?.querySelectorAll("span") ?? []).find((span) => span.textContent!.startsWith(`${pool} `))?.textContent;
const alertText = () => sheet()?.querySelector('[role="alert"]')?.textContent;
const sheetText = () => sheet()?.textContent ?? "";
/** what each char.update asks for; what it was counted from, its `expected`, is in voice/stale-change.test.tsx */
const updates = () =>
  sdk.payloads.filter((_, index) => sdk.calls[index] === "char.update").map((payload) => {
    const { expected, ...change } = payload as { characterId: string; patch: CharacterPatch; expected?: CharacterPatch };
    return change;
  });
// a boolean: a failed match on an element prints the whole document
const hasFocus = (element: Element | undefined) => element !== undefined && document.activeElement === element;
const click = (target: HTMLElement | undefined) => act(async () => target!.click());
const press = (target: HTMLElement | undefined) => {
  target!.focus();
  return click(target);
};
const pageButton = () => Array.from(sheet()?.querySelectorAll("button") ?? []).find((button) => button.textContent === "Open the Dragonbane page");
const hotkey = () => act(async () => sdk.hotkeys[HOTKEY_ID]!.handler("down"));

/** answers char.update as the server does: each patch over the character stored so far */
function answerUpdates(stored: CharacterView) {
  sdk.answers["char.update"] = async (payload) => (stored = withPatch(stored, (payload as { patch: CharacterPatch }).patch));
}
/** an action that stays pending until the returned function settles it */
function holdAnswer(action: string, value: unknown) {
  let finish = () => {};
  sdk.answers[action] = () => new Promise((resolve) => (finish = () => resolve(value)));
  return () => act(async () => finish());
}
function choose(select: HTMLSelectElement, value: string) {
  select.value = value;
  return act(async () => select.dispatchEvent(new Event("change", { bubbles: true })));
}
const valueField = () => Array.from(sheet()?.querySelectorAll("section") ?? []).find((section) => section.querySelector("h2")?.textContent === "Quick changes");
/** a condition's toggle in the value field */
const condition = (name: string) =>
  Array.from(valueField()?.querySelectorAll<HTMLButtonElement>("button[aria-pressed]") ?? []).find((button) => button.textContent === name);
const pressed = (name: string) => condition(name)?.getAttribute("aria-pressed");
/** focuses the field and types over its value, as a user does */
function typeInto(input: HTMLInputElement | undefined, value: string) {
  return act(async () => {
    // Leaving the field focused before sets what was typed there.
    input!.focus();
    // React tracks the value it set; the prototype's setter bypasses that, as typing does.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const focus = (target: HTMLElement | undefined) => act(async () => target!.focus());
/** presses the key and says whether the browser's own reaction to it, such as scrolling, was prevented */
const keyDown = async (target: HTMLElement | undefined, key: string) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  await act(async () => target!.dispatchEvent(event));
  return event.defaultPrevented;
};
const leave = (target: HTMLElement | undefined) => act(async () => target!.blur());

test("the button names the sheet, says it opens a dialog and toggles it, reporting whether it is open", async () => {
  await mount([asta], { open: false });
  const button = toggleButton()!;
  expect([button.title, button.getAttribute("aria-haspopup"), button.getAttribute("aria-expanded"), isOpen()]).toEqual([
    "Character sheet",
    "dialog",
    "false",
    false,
  ]);
  await click(button);
  expect([button.getAttribute("aria-expanded"), isOpen()]).toEqual(["true", true]);
  await click(button);
  expect([button.getAttribute("aria-expanded"), isOpen()]).toEqual(["false", false]);
});

test("with an active character the sheet shows its name, the quick changes, the skills and the abilities, and leaves the rest to the page", async () => {
  await mount([asta]);
  expect(title()).toBe("Asta");
  expect(headings()).toEqual(["Asta", "Quick changes", "Skills", "Abilities"]);
  const subheadings = Array.from(sheet()!.querySelectorAll("h3"), (heading) => heading.textContent);
  expect(subheadings).toEqual(["Core skills", "Innate abilities", "Heroic abilities"]);
  expect([reading("HP"), reading("WP")]).toEqual(["HP 9 / 14", "WP 11 / 11"]);
  const fields = Array.from(sheet()!.querySelectorAll("input, select, textarea"), (field) => sheet()!.querySelector(`label[for="${field.id}"]`)?.textContent);
  expect([pageButton() !== undefined, fields]).toEqual([true, ["Active character", "HP", "WP"]]);
  expect(sheetText()).not.toContain("Edit the whole sheet");
});

/** the choice of the next roll, which a line for screen readers names; the language switch has its name in aria-label */
const NEXT_ROLL = '[role="radiogroup"][aria-labelledby]';
/** the sheet's parts from top to bottom, those inside the frame of tabs one by one */
const parts = () =>
  Array.from(sheet()!.children).flatMap((child) => {
    if (child.querySelector('[role="tablist"]')) return Array.from(child.children);
    const panel = child.querySelector('[role="tabpanel"]');
    return panel ? [...Array.from(panel.children), ...Array.from(child.children).slice(1)] : [child];
  });
const order = () =>
  parts().map((part) => {
    if (part.querySelector('[role="tablist"]')) return "tabs";
    if (part.querySelector(NEXT_ROLL)) return "choice of the next roll";
    return part.querySelector("h2, label")?.textContent ?? part.textContent;
  });

test("below the value field come the tabs, the choice of the next roll with the channel line, the skills, the abilities, the button to the page and the hotkey", async () => {
  await mount([asta, brann]);
  expect(order()).toEqual([
    "Asta",
    "Active character",
    "Quick changes",
    "tabs",
    "choice of the next roll",
    "Skills",
    "Abilities",
    "Open the Dragonbane page",
    "Turn on hotkeys in your settings to bind a key to this sheet.",
  ]);
  const setup = parts().find((child) => child.querySelector(NEXT_ROLL))!;
  expect(setup.lastElementChild?.textContent).toBe("Rolls go to: #General");
});

/** what a direct child of the value field is */
function partOf(child: Element): string {
  if (child.querySelector('[role="status"]')) return "status";
  if (child.querySelector("label")) return `row ${child.querySelector("label")!.textContent}`;
  const toggles = Array.from(child.querySelectorAll("button[aria-pressed]"), (button) => button.textContent);
  return toggles.length > 0 ? toggles.join(" ") : child.tagName;
}

test("the value field is a region named by its heading, \"Quick changes\"", async () => {
  await mount([asta]);
  const name = document.getElementById(valueField()!.getAttribute("aria-labelledby") ?? "");
  expect([name?.tagName, name?.textContent]).toEqual(["H2", "Quick changes"]);
});

test("the value field follows the header and the choice and holds the HP row, the WP row, the six conditions and the status in this order", async () => {
  await mount([asta, brann]);
  const first = (child: Element) => child.querySelector("h2, label")?.textContent;
  expect(Array.from(sheet()!.children).slice(0, 3).map(first)).toEqual(["Asta", "Active character", "Quick changes"]);
  expect(Array.from(valueField()!.children).map(partOf)).toEqual([
    "H2",
    "row HP",
    "row WP",
    "Exhausted Sickly Dazed Angry Scared Disheartened",
    "status",
  ]);
  expect(valueField()!.querySelector("h2")!.className).toBe("sr-only");
});

test("the value field and the tabs stick together to the top of the scrolling sheet over both of its edges, on the sheet's background and without shrinking, and the value field scrolls in itself on a low window", async () => {
  await mount([asta]);
  const head = valueField()!.parentElement!;
  expect([head.parentElement === sheet(), head.contains(tabList())]).toEqual([true, true]);
  expect([sheet()!.style.padding, sheet()!.style.overflowY]).toEqual(["16px", "auto"]);
  const { position, top, background, margin, zIndex, flexShrink } = head.style;
  expect([position, top, background, margin, zIndex, flexShrink]).toEqual(["sticky", "-16px", "var(--background)", "0px -16px -8px", "1", "0"]);
  const { padding, maxHeight, overflowY } = valueField()!.style;
  expect([padding, maxHeight, overflowY]).toEqual(["4px 16px", "60vh", "auto"]);
});

test("the sheet's scroll padding follows the height of the value field with the tabs, so a row focused below is not scrolled under it, and goes with the field", async () => {
  let report = () => {};
  const original = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) {
      report = callback;
    }
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  try {
    await mount([asta]);
    Object.defineProperty(valueField()!.parentElement, "offsetHeight", { value: 237, configurable: true });
    report();
    // The second value sizes what is below the head.
    expect([sheet()!.style.scrollPaddingTop, sheet()!.style.getPropertyValue("--voice-head")]).toEqual(["237px", "237px"]);
    act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
    expect([valueField() === undefined, sheet()!.style.scrollPaddingTop, sheet()!.style.getPropertyValue("--voice-head")]).toEqual([true, "", ""]);
  } finally {
    globalThis.ResizeObserver = original;
  }
});

test("a pool's name, −1, value, maximum, +1, live region and bar stand in this order in one wrapping row, the bar in the room left and on a line of its own below 4rem", async () => {
  await mount([asta]);
  const rows = Array.from(valueField()!.children).filter((child) => child.querySelector("label"));
  const partIn = (part: Element) =>
    part.querySelector('[role="meter"]')?.getAttribute("aria-label") ?? part.getAttribute("aria-label") ?? (part.textContent || part.tagName);
  expect(rows.map((row) => Array.from(row.children, partIn))).toEqual([
    ["HP", "HP −1", "INPUT", "/ 14", "HP +1", "HP 9 / 14", "Hit points"],
    ["WP", "WP −1", "INPUT", "/ 11", "WP +1", "WP 11 / 11", "Willpower points"],
  ]);
  const styles = rows.map((row) => [(row as HTMLElement).style.display, (row as HTMLElement).style.flexWrap, (row.lastElementChild as HTMLElement).style.flex]);
  expect(styles).toEqual([
    ["flex", "wrap", "1 1 4rem"],
    ["flex", "wrap", "1 1 4rem"],
  ]);
});

test("the parts of the value field stand 6 px apart", async () => {
  await mount([asta]);
  expect(valueField()!.style.gap).toBe("6px");
});

test("each pool has a bar named in full with its limits and value, and a pushed value is said in the pool's live region", async () => {
  await mount([asta]);
  const bars = () =>
    Array.from(valueField()!.querySelectorAll('[role="meter"]'), (bar) =>
      ["aria-label", "aria-valuemin", "aria-valuemax", "aria-valuenow"].map((name) => bar.getAttribute(name)),
    );
  const said = () => Array.from(valueField()!.querySelectorAll('[aria-live="polite"]'), (region) => [region.textContent, region.className]);
  expect(bars()).toEqual([
    ["Hit points", "0", "14", "9"],
    ["Willpower points", "0", "11", "11"],
  ]);
  expect(said()).toEqual([
    ["HP 9 / 14", "sr-only"],
    ["WP 11 / 11", "sr-only"],
  ]);
  act(() => sdk.push({ type: "character", character: { ...asta, hp: { current: 8, max: 14 } }, active: true }));
  expect([bars()[0], said()[0]]).toEqual([
    ["Hit points", "0", "14", "8"],
    ["HP 8 / 14", "sr-only"],
  ]);
});

test("only the language switch, the choice, the value field, the tabs, the choice of the next roll, the skill rows, the Use and card buttons, the button to the page and the key picker can be used, none of them locked", async () => {
  sdk.hotkeysEnabled = true;
  await mount([asta, brann]);
  const controls = Array.from(sheet()!.querySelectorAll<HTMLInputElement>("input, select, textarea, button"));
  const usable = controls.filter((control) => !control.disabled && !control.readOnly);
  expect(usable.length).toBe(controls.length);
  const nameOf = (control: HTMLElement) =>
    control.getAttribute("aria-label") ?? sheet()!.querySelector(`label[for="${control.id}"]`)?.textContent ?? control.textContent;
  expect(usable.map(nameOf)).toEqual([
    "Deutsch",
    "English",
    "Active character",
    "Rest",
    "HP −1",
    "HP",
    "HP +1",
    "WP −1",
    "WP",
    "WP +1",
    "Exhausted",
    "Sickly",
    "Dazed",
    "Angry",
    "Scared",
    "Disheartened",
    "Skills",
    "Fight",
    "Gear",
    "Notes",
    "No boon or bane",
    "Boon",
    "Bane",
    "Roll Sneaking (14)",
    "Card: Sneaking",
    "Card: Night eyes",
    "Use Steady hand (3 WP)",
    "Card: Steady hand",
    "Open the Dragonbane page",
    "Not bound",
  ]);
  const hp = labelled("HP")!;
  expect([hp.type, hp.min, hp.max, hp.value, labelled("WP")!.max, labelled("WP")!.value]).toEqual(["number", "0", "14", "9", "11", "11"]);
  const buttons = Array.from(sheet()!.querySelectorAll("button")).map((button) => button.textContent!);
  expect(buttons.filter((text) => text.startsWith("Add") || text === "Remove")).toEqual([]);
  expect(sheetText()).not.toContain("You have unsaved changes");
});

/** at 0 HP with this many death roll successes and failures */
const dying = (successes: number, failures: number): CharacterView => ({ ...asta, hp: { current: 0, max: 14 }, deathRolls: { successes, failures } });
const deathRolls = () => valueField()?.querySelector<HTMLElement>('[role="group"]') ?? undefined;
const circle = (count: "successes" | "failures", number: number) => named(`Death roll ${count}: ${number} of 3`);
const circles = () => Array.from(deathRolls()?.querySelectorAll("button") ?? []);
const saidDeathRolls = () => deathRolls()?.querySelector('[aria-live="polite"]')?.textContent;
const CIRCLE_NAMES = ["successes", "failures"].flatMap((count) => [1, 2, 3].map((number) => `Death roll ${count}: ${number} of 3`));

test("at 0 HP a group named Death rolls stands between the HP and the WP row, one wrapping row of both counts with three circles each", async () => {
  await mount([dying(0, 0)]);
  const parts = Array.from(valueField()!.children);
  expect(parts.map((part) => part.getAttribute("role") ?? partOf(part))).toEqual(["H2", "row HP", "group", "row WP", CONDITION_NAMES.join(" "), "status"]);
  const group = deathRolls()!;
  expect(document.getElementById(group.getAttribute("aria-labelledby")!)?.textContent).toBe("Death rolls");
  expect(Array.from(group.children, (part) => [part.textContent, part.querySelectorAll("button").length])).toEqual([
    ["Death rolls", 0],
    ["Successes", 3],
    ["Failures", 3],
    ["Death rolls: 0/3 successes, 0/3 failures", 0],
  ]);
  expect([group.style.display, group.style.flexWrap]).toEqual(["flex", "wrap"]);
  expect(circles().map((button) => button.getAttribute("aria-label"))).toEqual(CIRCLE_NAMES);
  expect(circles().every((button) => parseFloat(button.style.width) >= 24 && parseFloat(button.style.height) >= 24)).toBe(true);
});

test("each circle up to the saved count is pressed and filled, the others are not, told apart by shape", async () => {
  await mount([dying(1, 2)]);
  const state = circles().map((button) => [button.getAttribute("aria-pressed"), button.querySelector("svg")!.getAttribute("fill")]);
  const filled = ["true", "currentColor"];
  const empty = ["false", "none"];
  expect(state).toEqual([filled, empty, empty, filled, filled, empty]);
});

test.each([
  ["successes", 0, 1, 1],
  ["successes", 0, 3, 3],
  ["failures", 1, 3, 3],
  ["failures", 1, 1, 0],
  ["failures", 3, 1, 1],
  ["failures", 3, 3, 2],
] as const)("with %s at %i a click on circle %i sends exactly that count as %i", async (count, saved, number, sent) => {
  await mount([{ ...dying(0, 0), deathRolls: { successes: 0, failures: 0, [count]: saved } }]);
  await click(circle(count, number));
  expect(updates()).toEqual([{ characterId: asta.id, patch: { deathRolls: { [count]: sent } } }]);
});

test("while a change is on its way the circles are marked disabled, keep the focus and send nothing, then show the answer", async () => {
  const finish = holdAnswer("char.update", dying(0, 1));
  await mount([dying(0, 0)]);
  await press(circle("failures", 1));
  await click(circle("failures", 2));
  expect(updates().length).toBe(1);
  expect(circles().map((button) => button.getAttribute("aria-disabled"))).toEqual(Array(6).fill("true"));
  expect([hasFocus(circle("failures", 1)), circle("failures", 1)!.disabled]).toEqual([true, false]);
  await finish();
  expect([circles().some((button) => button.hasAttribute("aria-disabled")), circle("failures", 1)!.getAttribute("aria-pressed")]).toEqual([false, "true"]);
});

test("a pushed death roll is said in the group's own live region, which only screen readers get", async () => {
  await mount([dying(0, 0)]);
  const region = deathRolls()!.querySelector('[aria-live="polite"]')!;
  act(() => sdk.push({ type: "character", character: dying(0, 1), active: true }));
  expect([saidDeathRolls(), region.className, region.isConnected]).toEqual(["Death rolls: 0/3 successes, 1/3 failures", "sr-only", true]);
  expect(valueField()!.querySelectorAll('[aria-live="polite"]').length).toBe(3);
});

test("above 0 HP there are no death rolls, and a push that heals takes them away", async () => {
  await mount([dying(2, 0)]);
  const atZero = circles().length;
  act(() => sdk.push({ type: "character", character: { ...asta, hp: { current: 1, max: 14 } }, active: true }));
  expect([atZero, circles().length, sheetText().includes("Death rolls")]).toEqual([6, 0, false]);
});

const heal = () => act(() => sdk.push({ type: "character", character: { ...asta, hp: { current: 1, max: 14 } }, active: true }));

test("healing that takes away the circle with the focus hands the focus to the HP field", async () => {
  await mount([dying(0, 1)]);
  circle("failures", 2)!.focus();
  const before = hasFocus(circle("failures", 2));
  heal();
  expect([before, circles().length, hasFocus(labelled("HP"))]).toEqual([true, 0, true]);
});

test("healing leaves the focus where it is outside the circles, in the sheet and in the chat", async () => {
  await mount([dying(0, 1)]);
  const chat = document.body.appendChild(document.createElement("input"));
  const kept = [named("WP −1")!, chat].map((elsewhere) => {
    act(() => sdk.push({ type: "character", character: dying(0, 1), active: true }));
    elsewhere.focus();
    const atZero = circles().length;
    // React gives a focus taken during its update back, so only the blur tells of it.
    let blurs = 0;
    elsewhere.addEventListener("blur", () => blurs++);
    heal();
    return [atZero, circles().length, hasFocus(elsewhere), blurs];
  });
  chat.remove();
  expect(kept).toEqual([
    [6, 0, true, 0],
    [6, 0, true, 0],
  ]);
});

test("at 0 HP the six circles follow HP +1 and come before WP −1 in reading order", async () => {
  await mount([dying(0, 0)]);
  const names = Array.from(valueField()!.querySelectorAll("button"), (button) => button.getAttribute("aria-label") ?? button.textContent);
  expect(names).toEqual(["HP −1", "HP +1", ...CIRCLE_NAMES, "WP −1", "WP +1", ...CONDITION_NAMES]);
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : [join(dir, entry.name)]));
}

// The host's Tailwind generates only the classes that occur in its ui sources.
test("every class on the button and the open sheet occurs in the host's ui sources", async () => {
  const uiDir = join(import.meta.dir, "../../.repos/sharkord/packages/ui/src");
  if (!existsSync(uiDir)) throw new Error(`HOST_SOURCES_MISSING: ${uiDir} does not exist; run \`bun run setup\` to check out the pinned host sources`);
  const hostTokens = new Set(sourceFiles(uiDir).flatMap((path) => readFileSync(path, "utf8").split(/[\s'"`{}()]+/)));
  sdk.hotkeysEnabled = true;
  sdk.currentVoiceChannelId = 20;
  sdk.answers.roll = async () => ({ value: 14, rolls: [20], keptIndex: 0, outcome: "failure" });
  await mount([dying(1, 0), brann]);
  // A failed roll adds the offer to push.
  await click(named("Roll Sneaking (14)"));
  expect([circles().length, rollPlace().querySelectorAll('[role="group"] button').length]).toEqual([6, 5]);
  const shownClasses = () => Array.from(container.querySelectorAll("[class]")).flatMap((element) => Array.from(element.classList));
  const classes = shownClasses();
  await click(tab("Fight"));
  expect(named("Card: Longbow") !== undefined).toBe(true);
  // A combat adds its order, the tab's mark and the announcement.
  act(() => sdk.push({ type: "combat", channelId: 20, combat: { round: 1, current: 0, participants: [{ name: "Asta", card: 1, userId: 7 }] } }));
  expect(tab("Fight Your turn") !== undefined).toBe(true);
  classes.push(...shownClasses());
  await click(tab("Gear"));
  sdk.answers["char.update"] = async () => ({ ...asta, gear: [] });
  await click(named("Remove Rope"));
  expect(named("Undo: Rope removed") !== undefined).toBe(true);
  classes.push(...shownClasses());
  await click(tab("Notes"));
  sdk.answers["char.update"] = () => Promise.reject(new Error(`CHAR_CHANGED: ${en.server.characters.changed}`));
  const notes = panel()!.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(notes, "New");
    notes.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => notes.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  expect(panel()!.querySelector('[role="group"]') !== null).toBe(true);
  classes.push(...shownClasses());
  act(() => dropNotes(asta.id));
  expect(classes).toContain("h-8");
  expect(classes.length).toBeGreaterThan(100);
  expect([...new Set(classes)].filter((token) => !hostTokens.has(token))).toEqual([]);
});

test.each([
  ["HP −1", { hp: { current: 8 } }],
  ["HP +1", { hp: { current: 10 } }],
  ["WP −1", { wp: { current: 10 } }],
] as const)("%s sends one update with the saved value changed by one", async (name, patch) => {
  answerUpdates(asta);
  await mount([asta]);
  await click(named(name));
  expect(updates()).toEqual([{ characterId: asta.id, patch }]);
});

const CONDITION_NAMES = ["Exhausted", "Sickly", "Dazed", "Angry", "Scared", "Disheartened"];

test("the six conditions are toggle buttons in order, pressed as saved, and a click sends the opposite of the saved value", async () => {
  answerUpdates(asta);
  await mount([asta]);
  const toggles = Array.from(valueField()!.querySelectorAll<HTMLButtonElement>("button[aria-pressed]"));
  expect(toggles.map((toggle) => [toggle.textContent, toggle.getAttribute("aria-pressed"), toggle.dataset.variant])).toEqual([
    ["Exhausted", "false", "outline"],
    ["Sickly", "false", "outline"],
    ["Dazed", "true", "default"],
    ["Angry", "false", "outline"],
    ["Scared", "false", "outline"],
    ["Disheartened", "false", "outline"],
  ]);
  await click(condition("Dazed"));
  await click(condition("Angry"));
  expect(updates()).toEqual([
    { characterId: asta.id, patch: { conditions: { dazed: false } } },
    { characterId: asta.id, patch: { conditions: { angry: true } } },
  ]);
  expect([pressed("Dazed"), pressed("Angry")]).toEqual(["false", "true"]);
});

test("a condition changed elsewhere shows on its button, and the next click sends the opposite of that saved value", async () => {
  answerUpdates({ ...asta, conditions: { ...asta.conditions, scared: true } });
  await mount([asta]);
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: { ...asta.conditions, scared: true } }, active: true }));
  expect(CONDITION_NAMES.map(pressed)).toEqual(["false", "false", "true", "false", "true", "false"]);
  await click(condition("Scared"));
  expect(updates()).toEqual([{ characterId: asta.id, patch: { conditions: { scared: false } } }]);
});

test.each([
  ["HP −1", { hp: { current: 0, max: 14 } }],
  ["WP +1", { wp: { current: 11, max: 11 } }],
] as const)("%s at its limit is marked disabled, dimmed and sends nothing", async (name, pools) => {
  await mount([{ ...asta, ...pools }]);
  expect([named(name)!.getAttribute("aria-disabled"), named(name)!.style.opacity, named(name)!.disabled]).toEqual(["true", "0.5", false]);
  await click(named(name));
  expect(updates()).toEqual([]);
});

test("a second click before the answer sends nothing, and the answer shows in the display", async () => {
  const finish = holdAnswer("char.update", { ...asta, hp: { current: 8, max: 14 } });
  await mount([asta]);
  await click(named("HP −1"));
  await click(named("HP −1"));
  await click(condition("Sickly"));
  expect(updates().length).toBe(1);
  expect([named("HP −1")!.getAttribute("aria-disabled"), condition("Sickly")!.getAttribute("aria-disabled"), reading("HP")]).toEqual(["true", "true", "HP 9 / 14"]);
  await finish();
  expect([named("HP −1")!.hasAttribute("aria-disabled"), condition("Sickly")!.hasAttribute("aria-disabled"), reading("HP")]).toEqual([false, false, "HP 8 / 14"]);
});

test("a typed pool value and Enter send exactly that value once, and the blur that follows sends nothing", async () => {
  // The answer is held across Enter and the blur: once it is in, the saved value alone would stop a second send.
  const finish = holdAnswer("char.update", { ...asta, hp: { current: 5, max: 14 } });
  await mount([asta]);
  await typeInto(labelled("HP"), "5");
  expect(updates()).toEqual([]);
  await keyDown(labelled("HP"), "Enter");
  await leave(labelled("HP"));
  expect(updates()).toStrictEqual([{ characterId: asta.id, patch: { hp: { current: 5 } } }]);
  await finish();
  expect(updates().length).toBe(1);
  expect([labelled("HP")!.value, reading("HP")]).toEqual(["5", "HP 5 / 14"]);
});

test.each([
  ["HP", "40", { hp: { current: 14 } }],
  ["HP", "-3", { hp: { current: 0 } }],
  ["WP", "40", { wp: { current: 11 } }],
] as const)("%s typed as %s is held to the pool's limits", async (pool, typed, patch) => {
  await mount([{ ...asta, wp: { current: 4, max: 11 } }]);
  await typeInto(labelled(pool), typed);
  await keyDown(labelled(pool), "Enter");
  expect(updates()).toStrictEqual([{ characterId: asta.id, patch }]);
});

test.each(["9", "", "1.5"])("a pool typed as %p sends nothing on Enter and shows the saved value again", async (typed) => {
  await mount([asta]);
  await typeInto(labelled("HP"), typed);
  await keyDown(labelled("HP"), "Enter");
  await leave(labelled("HP"));
  expect([updates(), labelled("HP")!.value]).toEqual([[], "9"]);
});

test("leaving a pool field sets the typed value as Enter does", async () => {
  await mount([asta]);
  await typeInto(labelled("WP"), "5");
  await leave(labelled("WP"));
  expect(updates()).toStrictEqual([{ characterId: asta.id, patch: { wp: { current: 5 } } }]);
});

test("a set pool value stays in the field while the saved one is still the old, until the answer arrives", async () => {
  const finish = holdAnswer("char.update", { ...asta, hp: { current: 6, max: 14 } });
  await mount([asta]);
  await typeInto(labelled("HP"), "7");
  await keyDown(labelled("HP"), "Enter");
  expect([labelled("HP")!.value, reading("HP")]).toEqual(["7", "HP 9 / 14"]);
  await finish();
  expect([labelled("HP")!.value, reading("HP")]).toEqual(["6", "HP 6 / 14"]);
});

test("a refused pool value gives way to the saved value again", async () => {
  sdk.answers["char.update"] = async () => {
    throw new Error(NO_WRITE);
  };
  await mount([asta]);
  await typeInto(labelled("HP"), "7");
  await keyDown(labelled("HP"), "Enter");
  expect([updates().length, labelled("HP")!.value]).toEqual([1, "9"]);
});

test("a change from elsewhere replaces a set pool value that is still on its way", async () => {
  holdAnswer("char.update", asta);
  await mount([asta]);
  await typeInto(labelled("HP"), "7");
  await keyDown(labelled("HP"), "Enter");
  act(() => sdk.push({ type: "character", character: { ...asta, hp: { current: 3, max: 14 } }, active: true }));
  expect(labelled("HP")!.value).toBe("3");
});

const wheel = (target: HTMLElement | undefined) => act(async () => target!.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, bubbles: true })));

test("the wheel over a focused pool field takes the focus from it, so it scrolls the sheet, and sends nothing", async () => {
  await mount([asta]);
  await focus(labelled("HP"));
  expect(hasFocus(labelled("HP"))).toBe(true);
  await wheel(labelled("HP"));
  expect([hasFocus(labelled("HP")), updates(), labelled("HP")!.value]).toEqual([false, [], "9"]);
});

test("the wheel over a pool field with a typed value sets that value once, as leaving does", async () => {
  await mount([asta]);
  await typeInto(labelled("WP"), "5");
  await wheel(labelled("WP"));
  expect(hasFocus(labelled("WP"))).toBe(false);
  expect(updates()).toStrictEqual([{ characterId: asta.id, patch: { wp: { current: 5 } } }]);
});

test("Escape in a pool field takes the typed value back and sends nothing, then and on leaving", async () => {
  await mount([asta]);
  await typeInto(labelled("HP"), "5");
  expect(labelled("HP")!.value).toBe("5");
  await keyDown(labelled("HP"), "Escape");
  expect(labelled("HP")!.value).toBe("9");
  await leave(labelled("HP"));
  expect(updates()).toEqual([]);
});

/** whether the sheet's own Escape handler keeps Radix from closing it */
function escapeKeepsSheetOpen() {
  const event = new Event("keydown", { cancelable: true });
  ui.sheetEscape?.(event);
  return event.defaultPrevented;
}

test("Escape leaves the sheet open only over a typed pool value that differs from the saved one", async () => {
  answerUpdates(asta);
  await mount([asta]);
  expect(ui.sheetEscape !== undefined).toBe(true);
  await focus(labelled("HP"));
  expect(escapeKeepsSheetOpen()).toBe(false);
  await typeInto(labelled("HP"), "5");
  expect(escapeKeepsSheetOpen()).toBe(true);
  await keyDown(labelled("HP"), "Escape");
  expect(escapeKeepsSheetOpen()).toBe(false);
  await typeInto(labelled("HP"), "5");
  await focus(named("HP −1"));
  expect(escapeKeepsSheetOpen()).toBe(false);
  await typeInto(labelled("WP"), "5");
  expect(escapeKeepsSheetOpen()).toBe(true);
  // typed back to the saved value: nothing to take back
  await typeInto(labelled("WP"), "11");
  expect(escapeKeepsSheetOpen()).toBe(false);
});

test("a pushed value shows in a pool field at once, and a typed value stays until it is set", async () => {
  await mount([asta]);
  await typeInto(labelled("HP"), "7");
  act(() => sdk.push({ type: "character", character: { ...asta, hp: { current: 3, max: 14 }, wp: { current: 4, max: 11 } }, active: true }));
  expect([labelled("HP")!.value, labelled("WP")!.value, reading("HP")]).toEqual(["7", "4", "HP 3 / 14"]);
  await keyDown(labelled("HP"), "Enter");
  expect(updates()).toStrictEqual([{ characterId: asta.id, patch: { hp: { current: 7 } } }]);
});

test("a typed pool value is sent while another quick change or a roll is on its way", async () => {
  const finishUpdate = holdAnswer("char.update", asta);
  const finishRoll = holdAnswer("roll", { value: 14, rolls: [7], keptIndex: 0, outcome: "success" });
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  await click(named("HP −1"));
  await typeInto(labelled("WP"), "5");
  await keyDown(labelled("WP"), "Enter");
  expect(updates()).toStrictEqual([
    { characterId: asta.id, patch: { hp: { current: 8 } } },
    { characterId: asta.id, patch: { wp: { current: 5 } } },
  ]);
  await finishUpdate();
  await finishRoll();
});

test.each([
  ["hp.current: Must be from 0 to HP max (14).", "Not saved: HP: Must be from 0 to HP max (14)."],
  ["Character not found.", "Not saved: Character not found."],
])("a rejected quick change (%s) shows the server's sentence as an alert and keeps the saved value", async (message, shown) => {
  sdk.answers["char.update"] = () => Promise.reject(new Error(message));
  await mount([asta]);
  await click(named("HP +1"));
  expect([alertText(), reading("HP")]).toEqual([shown, "HP 9 / 14"]);
});

test.each([
  ["5", 9, 14, 5],
  ["40", 9, 14, 14],
  ["-3", 9, 14, 0],
  [" 7 ", 9, 14, 7],
  ["0", 9, 14, 0],
  ["14", 9, 14, 14],
  ["9", 9, 14, undefined],
  ["40", 14, 14, undefined],
  ["-3", 0, 14, undefined],
  ["", 9, 14, undefined],
  ["1.5", 9, 14, undefined],
  ["1e1", 9, 14, undefined],
  ["five", 9, 14, undefined],
])("the pool text %p over a saved %p of %p sets %p", (text, saved, max, value) => {
  expect(commitPool(text, saved, max)).toBe(value);
});

test.each([
  ["3", 3],
  [" 3 ", 3],
  ["12", 12],
  ["007", 7],
  ["123456789012345", 123456789012345],
  ["", "passive"],
  ["  ", "passive"],
  ["0", "passive"],
  ["00", "passive"],
  ["variabel", "variabel"],
  [" variabel ", "variabel"],
  ["3 WP", "3 WP"],
  ["+3", "+3"],
  ["1.5", "1.5"],
  ["1e3", "1e3"],
  ["0x1F", "0x1F"],
  ["-1", "-1"],
  ["３", "３"],
  ["99999999999999999999", "99999999999999999999"],
])("the WP cost text %p asks for %p", (text, cost) => {
  expect(wpCostOf(text)).toBe(cost);
});

const abilities = (...list: CharacterView["abilities"]) => ({ ...asta, abilities: list });
const steady = { name: "Steady hand", kind: "heroic" as const, wpCost: "3" };
const useButton = () => named("Use Steady hand (3 WP)");
const abilityRows = () =>
  Array.from(sectionNamed("Abilities")?.querySelectorAll("li") ?? [], (row) => Array.from(row.querySelectorAll("span, button"), (part) => part.textContent));

test("each ability shows its name, its kind and its cost: Use with whole WP, passive for none or 0, the text for a word", async () => {
  const words = [
    { name: "Night eyes", kind: "innate" as const, wpCost: "" },
    { name: "Iron grip", kind: "innate" as const, wpCost: "0" },
    steady,
    { name: "Wild magic", kind: "heroic" as const, wpCost: " variabel " },
  ];
  await mount([abilities(...words)]);
  const groups = Array.from(sectionNamed("Abilities")!.querySelectorAll("h3"), (heading) => heading.textContent);
  expect(groups).toEqual(["Innate abilities", "Heroic abilities"]);
  expect(abilityRows().map((parts) => [parts[1], parts[2], parts.at(-2)])).toEqual([
    ["Night eyes", "Innate", "passive"],
    ["Iron grip", "Innate", "passive"],
    ["Steady hand", "Heroic", "Use · 3 WP"],
    ["Wild magic", "Heroic", "variabel"],
  ]);
  const badges = Array.from(sectionNamed("Abilities")!.querySelectorAll("[data-badge]"), (badge) => [badge.textContent, badge.getAttribute("data-variant")]);
  const buttons = Array.from(sectionNamed("Abilities")!.querySelectorAll("button"), (button) => [button.getAttribute("aria-label"), button.dataset.variant]);
  expect([badges, buttons]).toEqual([
    [
      ["passive", "outline"],
      ["passive", "outline"],
    ],
    [
      ["Card: Night eyes", "ghost"],
      ["Card: Iron grip", "ghost"],
      ["Use Steady hand (3 WP)", "outline"],
      ["Card: Steady hand", "ghost"],
      ["Card: Wild magic", "ghost"],
    ],
  ]);
});

test("an ability kind without entries has no heading, and without abilities there is no Abilities section", async () => {
  await mount([abilities(steady)]);
  expect(Array.from(sectionNamed("Abilities")!.querySelectorAll("h3"), (heading) => heading.textContent)).toEqual(["Heroic abilities"]);
  act(() => sdk.push({ type: "character", character: abilities(), active: true }));
  expect([sectionNamed("Abilities") === undefined, headings()]).toEqual([true, ["Asta", "Quick changes", "Skills"]]);
});

test("Use spends the ability's cost from the saved WP in one update, and the WP region says the new value", async () => {
  answerUpdates(asta);
  await mount([asta]);
  await click(useButton());
  expect(updates()).toEqual([{ characterId: asta.id, patch: { wp: { current: 8 } } }]);
  expect(reading("WP")).toBe("WP 8 / 11");
});

test("a held Enter uses an ability once", async () => {
  await mount([asta]);
  const presses = [false, true].map((repeat) => useButton()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true })));
  expect(presses).toEqual([true, false]);
});

test("Use spends from the WP saved last, also after a change from elsewhere", async () => {
  await mount([asta]);
  act(() => sdk.push({ type: "character", character: { ...asta, wp: { current: 6, max: 11 } }, active: true }));
  await click(useButton());
  expect(updates()).toEqual([{ characterId: asta.id, patch: { wp: { current: 3 } } }]);
});

test("with fewer WP than the cost Use is dimmed and marked disabled, says how many are missing and sends nothing", async () => {
  await mount([{ ...asta, wp: { current: 2, max: 11 } }]);
  const button = useButton()!;
  expect([button.getAttribute("aria-disabled"), button.style.opacity, button.disabled, button.title, describedBy(button)]).toEqual([
    "true",
    "0.5",
    false,
    "1 more WP needed",
    "1 more WP needed",
  ]);
  await press(button);
  expect([updates(), hasFocus(button)]).toEqual([[], true]);
});

test("with exactly the cost in WP Use spends all of them, and has no description", async () => {
  answerUpdates(asta);
  await mount([{ ...asta, wp: { current: 3, max: 11 } }]);
  expect([useButton()!.hasAttribute("aria-describedby"), useButton()!.title, useButton()!.hasAttribute("aria-disabled")]).toEqual([false, "", false]);
  await click(useButton());
  expect(updates()).toEqual([{ characterId: asta.id, patch: { wp: { current: 0 } } }]);
});

test("a second Use before the answer sends nothing, and the button is marked disabled meanwhile, not dimmed", async () => {
  const finish = holdAnswer("char.update", { ...asta, wp: { current: 8, max: 11 } });
  await mount([asta]);
  await click(useButton());
  await click(useButton());
  expect([updates().length, useButton()!.getAttribute("aria-disabled"), useButton()!.style.opacity]).toEqual([1, "true", ""]);
  await finish();
});

test("a refused Use shows the server's message as Not saved", async () => {
  sdk.answers["char.update"] = () => Promise.reject(new Error("Character not found."));
  await mount([asta]);
  await click(useButton());
  expect(alerts()).toEqual(["Not saved: Character not found."]);
});

test("Use needs no open channel and does not point to the channel line", async () => {
  sdk.selectedChannelId = undefined;
  await mount([asta]);
  expect([useButton()!.hasAttribute("aria-describedby"), useButton()!.hasAttribute("aria-disabled")]).toEqual([false, false]);
  await click(useButton());
  expect([updates().length, rolls().length]).toEqual([1, 0]);
});

const header = () => sheet()!.firstElementChild as HTMLElement;
const headerParts = () => Array.from(header().children, (part) => (part.querySelector('[role="radiogroup"]') ? "switch" : part.tagName));
const intro = () => header().querySelector("p")!;

test("with an active character the header is one wrapping row of its name, which takes the room left, the introduction and the language switch", async () => {
  await mount([asta]);
  const { display, flexDirection, flexWrap, paddingRight } = header().style;
  expect([display, flexDirection, flexWrap, paddingRight]).toEqual(["flex", "row", "wrap", "24px"]);
  const name = header().querySelector("h2")!;
  expect([name.style.flexGrow, name.style.minWidth, name.style.overflowWrap]).toEqual(["1", "0", "anywhere"]);
  expect(headerParts()).toEqual(["H2", "P", "switch"]);
  expect((header().lastElementChild as HTMLElement).style.display).toBe("contents");
});

test("with an active character only screen readers get the introduction", async () => {
  await mount([asta]);
  expect([intro().className, intro().textContent]).toEqual(["sr-only", "Your active character. Quick changes are saved at once."]);
});

test.each([
  ["the list loads", openWhileLoading],
  [
    "the load failed",
    async () => {
      await openWhileLoading();
      await act(async () => sdk.rejectList(new Error("The plugin is not running.")));
    },
  ],
  ["there is no character", () => mount([])],
  ["no character is active", () => mount([brann])],
])("while %s the header is a column that shows its introduction above the language switch", async (_state, reach) => {
  await reach();
  expect([header().style.flexDirection, header().style.display, headerParts()]).toEqual(["", "", ["H2", "P", "switch"]]);
  expect([intro().className, intro().textContent]).toEqual(["", "Your active character opens here."]);
  expect(header().querySelector("h2")!.hasAttribute("style")).toBe(false);
  const switchLine = header().lastElementChild as HTMLElement;
  expect([switchLine.style.display, switchLine.style.flexWrap]).toEqual(["flex", "wrap"]);
});

test("without characters the sheet points to the page and has no quick changes", async () => {
  await mount([]);
  expect(title()).toBe("Character sheet");
  expect(sheetText()).toContain("You have no character yet. Create one on the Dragonbane page.");
  expect(headings()).toEqual(["Character sheet"]);
});

test("a single character can be deselected with No character, which sends null, and be chosen again", async () => {
  await mount([asta]);
  const options = () => Array.from(labelled("Active character")!.querySelectorAll("option"), (option) => option.textContent);
  expect([options(), labelled("Active character")!.value]).toEqual([["No character", "Asta"], asta.id]);

  await choose(labelled("Active character")!, "");
  expect([sdk.calls.at(-1), sdk.payloads.at(-1)]).toEqual(["char.setActive", { characterId: null }]);
  expect([title(), labelled("Active character")!.value, headings()]).toEqual(["Character sheet", "", ["Character sheet"]]);

  await choose(labelled("Active character")!, asta.id);
  expect(sdk.payloads.at(-1)).toEqual({ characterId: asta.id });
  expect([title(), labelled("Active character")!.value]).toEqual(["Asta", asta.id]);
});

test("with two characters the choice sends one setActive and the sheet shows the chosen one", async () => {
  await mount([asta, brann]);
  const select = labelled("Active character")!;
  expect(select.value).toBe(asta.id);
  await choose(select, brann.id);
  expect(sdk.calls.filter((call) => call === "char.setActive")).toEqual(["char.setActive"]);
  expect(sdk.payloads.at(-1)).toEqual({ characterId: brann.id });
  expect([title(), labelled("Active character")!.value]).toEqual(["Brann", brann.id]);
});

test("characters without an active one show the choice on No character and no quick changes", async () => {
  await mount([{ ...asta, active: false }, brann]);
  const select = labelled("Active character")!;
  expect([select.value, select.selectedOptions[0]?.textContent]).toEqual(["", "No character"]);
  expect(headings()).toEqual(["Character sheet"]);
});

test("the shown character deleted elsewhere leads to the choice, without its old values or error", async () => {
  sdk.answers["char.update"] = () => Promise.reject(new Error("Character not found."));
  await mount([asta, brann]);
  await click(named("HP +1"));
  expect(alertText()).toBe("Not saved: Character not found.");
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  expect([labelled("Active character")!.value, headings(), alertText()]).toEqual(["", ["Character sheet"], undefined]);
  expect(sheetText()).not.toContain("Asta");
  expect(reading("HP") === undefined).toBe(true);
});

test("the Dragonbane page and the voice button load the list once together, and a push changes both", async () => {
  const page = document.createElement("div");
  document.body.append(page);
  render(<DragonbanePage />, page);
  await mount([asta]);
  expect(sdk.calls.filter((call) => call === "char.listMine").length).toBe(1);
  act(() => sdk.push({ type: "character", character: { ...asta, hp: { current: 3, max: 14 } }, active: true }));
  expect([page.querySelector('[role="meter"][aria-label="Hit points"]')?.getAttribute("aria-valuenow"), reading("HP")]).toEqual(["3", "HP 3 / 14"]);
});

/** The voice button, and the Dragonbane page with one change unsaved, its save bar placed as given. */
async function editBesideVoice(geometry: { windowWidth: number; left: number; right: number }) {
  const stage = stageSaveBar(geometry);
  restoreStage = stage.restore;
  await mount([asta], { open: false });
  const page = document.createElement("div");
  document.body.append(page);
  render(<DragonbanePage />, page);
  await click(Array.from(page.querySelectorAll("button")).find((button) => button.textContent === "Edit sheet"));
  await typeInto(labelled("Name", page), "Asta the Bold");
  return { ...stage, inset: () => saveBarInsetIn(page) };
}

test.each([
  [1280, 1264],
  [1024, 1008],
])("in a %p px window the page's save bar, ending at %p, is inset by the 464 px the open voice sheet covers", async (windowWidth, right) => {
  const { inset } = await editBesideVoice({ windowWidth, left: 314, right });
  expect(inset()).toBe(0);
  await click(toggleButton());
  expect(inset()).toBe(464);
});

test("a save bar that appears while the voice sheet is open is inset at once", async () => {
  const { inset } = await editBesideVoice({ windowWidth: 1280, left: 314, right: 1264 });
  const page = document.body.lastElementChild!;
  await click(Array.from(page.querySelectorAll("button")).find((button) => button.textContent === "Discard"));
  expect(inset()).toBeUndefined();
  await click(toggleButton());
  await click(Array.from(page.querySelectorAll("button")).find((button) => button.textContent === "Edit sheet"));
  await typeInto(labelled("Name", page), "Asta the Bold");
  expect(inset()).toBe(464);
});

test.each([
  ["its X", () => act(async () => ui.sheetClose!())],
  ["the hotkey", () => hotkey()],
  ["the button", () => click(toggleButton())],
  ["the button to the page", () => click(pageButton())],
  ["leaving voice", () => act(async () => roots[0]!.unmount())],
])("the save bar loses its inset when the voice sheet goes away by %s", async (_way, close) => {
  const { inset } = await editBesideVoice({ windowWidth: 1280, left: 314, right: 1264 });
  await click(toggleButton());
  expect(inset()).toBe(464);
  await close();
  expect([isOpen(), inset()]).toEqual([false, 0]);
});

test("the inset follows the window's width and the page's own width while the voice sheet stays open", async () => {
  const { inset, place, reportWindowResize, reportBarResize } = await editBesideVoice({ windowWidth: 1280, left: 314, right: 1264 });
  await click(toggleButton());
  place({ windowWidth: 1500, left: 314, right: 1264 });
  act(() => void reportWindowResize());
  expect(inset()).toBe(244);
  place({ windowWidth: 1500, left: 314, right: 1100 });
  act(() => reportBarResize());
  expect(inset()).toBe(80);
});

test("the inset goes where the save bar's left edge leaves too little beside the voice sheet", async () => {
  const { inset, place, reportWindowResize } = await editBesideVoice({ windowWidth: 1280, left: 314, right: 1264 });
  await click(toggleButton());
  expect(inset()).toBe(464);
  place({ windowWidth: 768, left: 298, right: 760 });
  act(() => void reportWindowResize());
  expect(inset()).toBe(0);
});

test("the open sheet is drawn as wide as the save bar's inset takes it to be: 480 px, or the whole of a narrower window", async () => {
  await mount([asta]);
  expect([VOICE_SHEET_WIDTH, ui.sheetWidth]).toEqual([480, "min(480px, 100vw)"]);
});

test("the slot registers the toggle hotkey under its label, and the key opens and closes the sheet", async () => {
  await mount([asta], { open: false });
  expect(Object.keys(sdk.hotkeys)).toEqual(["toggle-character-sheet"]);
  expect(sdk.hotkeys[HOTKEY_ID]?.label).toBe("Toggle character sheet");
  await hotkey();
  expect([isOpen(), toggleButton()!.getAttribute("aria-expanded")]).toEqual([true, "true"]);
  await hotkey();
  expect(isOpen()).toBe(false);
});

test.each([
  [true, true, false],
  [false, false, true],
])("with hotkeys enabled %p the key picker shows %p and the hint %p", async (enabled, picker, hint) => {
  sdk.hotkeysEnabled = enabled;
  await mount([asta]);
  expect([sheet()!.querySelector("[data-hotkey-input]") !== null, sheetText().includes("Turn on hotkeys in your settings to bind a key to this sheet.")]).toEqual([
    picker,
    hint,
  ]);
});

test("the sheet opens with the focus on itself and no outline, not on the language switch, so an arrow key scrolls instead of changing the language", async () => {
  await mount([asta]);
  expect([ui.openAutoFocus?.defaultPrevented, hasFocus(sheet()), sheet()!.style.outlineStyle]).toEqual([true, true, "none"]);
});

test("closing with the focus in the sheet hands it back to the button", async () => {
  await mount([asta]);
  named("WP −1")!.focus();
  await hotkey();
  expect([isOpen(), hasFocus(toggleButton())]).toEqual([false, true]);
});

test("closing by hotkey while typing outside the sheet leaves the focus there", async () => {
  const chat = document.createElement("input");
  document.body.append(chat);
  await mount([asta]);
  await press(chat);
  await hotkey();
  expect([isOpen(), hasFocus(chat)]).toEqual([false, true]);
});

test("closing takes the focus handling from Radix, which has no trigger to hand it back to", async () => {
  await mount([asta]);
  await hotkey();
  expect([isOpen(), ui.closeAutoFocus?.defaultPrevented]).toEqual([false, true]);
});

test("the sheet is not modal, and an interaction outside it does not close it", async () => {
  await mount([asta]);
  const outside = new Event("pointer-down-outside", { cancelable: true });
  ui.sheetInteractOutside?.(outside);
  expect([ui.sheetModal, outside.defaultPrevented]).toEqual([false, true]);
});

test("while the list loads the sheet says so and offers no choice yet", async () => {
  await openWhileLoading();
  expect([sheetText().includes("Loading your characters…"), sheetText().includes("You have no character yet")]).toEqual([true, false]);
});

test("a failed load shows the server's message instead of a choice", async () => {
  await openWhileLoading();
  await act(async () => sdk.rejectList(new Error("The plugin is not running.")));
  expect([sheetText().includes("Could not load your characters: The plugin is not running."), sheetText().includes("You have no character yet")]).toEqual([
    true,
    false,
  ]);
});

async function openAfterFailedLoad() {
  await openWhileLoading();
  await act(async () => sdk.rejectList(new Error("The plugin is not running.")));
}

test.each([
  ["while the list loads", openWhileLoading],
  ["after a failed load", openAfterFailedLoad],
  ["without a character", () => mount([])],
  ["without an active character", () => mount([{ ...asta, active: false }, brann])],
  ["with an active character", () => mount([asta])],
])("%s the sheet ends with a full-width button to the Dragonbane page and the hotkey line", async (_state, openSheet) => {
  await openSheet();
  expect([pageButton()?.dataset.variant, pageButton()?.dataset.size, pageButton()?.style.width]).toEqual(["outline", "sm", "100%"]);
  expect(order().slice(-2)).toEqual(["Open the Dragonbane page", "Turn on hotkeys in your settings to bind a key to this sheet."]);
});

test("the button opens this plugin's Dragonbane page once, with a new value each time so the host closes its drawers over an open page too", async () => {
  await mount([asta]);
  setSystemTime(new Date(1_000));
  await click(pageButton());
  expect(sdk.openedPages).toEqual([{ pluginId: "game-master", pageId: "dragonbane", params: { opened: "1000" } }]);
  await click(toggleButton());
  setSystemTime(new Date(2_500));
  await click(pageButton());
  expect(sdk.openedPages.map(({ params }) => params)).toEqual([{ opened: "1000" }, { opened: "2500" }]);
  expect([manifest.id, pages.map((page) => page.id)]).toEqual(["game-master", ["dragonbane", "gm"]]);
});

test("the button to the page closes the sheet and hands the focus back to the voice button", async () => {
  await mount([asta]);
  await press(pageButton());
  expect([isOpen(), toggleButton()!.getAttribute("aria-expanded"), hasFocus(toggleButton())]).toEqual([false, "false", true]);
});

const sneaking = asta.skills[0]!;
const awareness = { ...sneaking, name: "Awareness", attribute: "INT" as const, value: 9 };
const withSkills = (...skills: CharacterView["skills"]) => ({ ...asta, skills });

const sectionNamed = (name: string) => Array.from(sheet()?.querySelectorAll("section") ?? []).find((section) => section.querySelector("h2")?.textContent === name);
const rollSection = () => sectionNamed("Skills");
const rollButtons = () => Array.from(rollSection()?.querySelectorAll<HTMLButtonElement>('li button[aria-label^="Roll "]') ?? []);
/** a row's texts, the empty dot left out: name, bane, mark, its screen reader text and value */
const skillRows = () =>
  rollButtons().map((button) =>
    Array.from(button.querySelectorAll("span"))
      .filter((span) => span.children.length === 0 && span.textContent !== "")
      .map((span) => span.textContent)
      .join(" "),
  );
const rollNames = () => rollButtons().map((button) => button.getAttribute("aria-label"));
const rolls = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "roll");
const alerts = () => Array.from(valueField()?.querySelectorAll('[role="alert"]') ?? [], (alert) => alert.textContent!);
const rollAlert = () => alerts().find((text) => text.startsWith("Not rolled"));
const rollStatus = () => valueField()?.querySelector('[role="status"]')?.textContent;
const modes = () => Array.from(sheet()?.querySelectorAll<HTMLButtonElement>(`${NEXT_ROLL} [role="radio"]`) ?? []);
const modeOption = (text: string) => modes().find((radio) => radio.textContent === text);
const checkedMode = () => modes().filter((radio) => radio.getAttribute("aria-checked") === "true").map((radio) => radio.textContent);
/** the die a roll with this outcome keeps against a value of 14 */
const DIE = { success: 7, failure: 17, dragon: 1, demon: 20 };
/** what the server answers a skill roll with */
const checkResult = (outcome: CheckOutcome): CheckResult => ({ value: 14, rolls: [DIE[outcome]], keptIndex: 0, outcome });
const answerRolls = (outcome: CheckOutcome) => (sdk.answers.roll = async () => checkResult(outcome));
/** the texts a button points to with aria-describedby, joined by " / " */
const describedBy = (button: HTMLButtonElement) =>
  (button.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" / ");

test("each skill is a row over the width its card button leaves, in saved order with its name and value, named Roll after both", async () => {
  await mount([withSkills(sneaking, awareness)]);
  expect(skillRows()).toEqual(["Sneaking bane from Dazed 14", "Awareness 9"]);
  expect(rollNames()).toEqual(["Roll Sneaking (14)", "Roll Awareness (9)"]);
  expect(rollButtons().map((button) => [button.dataset.variant, button.style.flexGrow, button.style.justifyContent])).toEqual([
    ["ghost", "1", "space-between"],
    ["ghost", "1", "space-between"],
  ]);
});

const dotOf = (button: HTMLButtonElement) => button.querySelector('span[aria-hidden="true"]')?.className;

test("a trained skill shows a dot before its name, an untrained one an empty place", async () => {
  await mount([withSkills({ ...sneaking, trained: true }, { ...awareness, trained: false })]);
  expect(rollButtons().map(dotOf)).toEqual(["bg-primary", ""]);
});

test("Boon taken back to No boon or bane rolls without a mode", async () => {
  answerRolls("success");
  await mount([asta]);
  await click(modeOption("Boon"));
  await click(modeOption("No boon or bane"));
  await click(named("Roll Sneaking (14)"));
  expect(rolls()).toStrictEqual([{ kind: "skill", skillIndex: 0 }]);
});

test("the choice of the next roll is a radio group named by a line only screen readers get, with three options and none chosen", async () => {
  await mount([asta]);
  const group = sheet()!.querySelector(NEXT_ROLL)!;
  const line = document.getElementById(group.getAttribute("aria-labelledby") ?? "");
  const name = [line?.textContent, line?.className];
  const options = modes().map((radio) => [radio.textContent, radio.getAttribute("aria-checked"), radio.dataset.state, radio.tabIndex]);
  expect([name, options]).toEqual([
    ["Next roll", "sr-only"],
    [
      ["No boon or bane", "true", "active", 0],
      ["Boon", "false", "inactive", -1],
      ["Bane", "false", "inactive", -1],
    ],
  ]);
});

const tabbable = () => modes().filter((radio) => radio.tabIndex === 0).map((radio) => radio.textContent);

test("the arrow keys move the choice of the next roll and its focus, round from either end, and only the chosen option is reached by Tab", async () => {
  await mount([asta]);
  await focus(modeOption("No boon or bane"));
  await keyDown(modeOption("No boon or bane"), "ArrowRight");
  expect([checkedMode(), tabbable(), hasFocus(modeOption("Boon"))]).toEqual([["Boon"], ["Boon"], true]);
  await keyDown(modeOption("Boon"), "ArrowDown");
  expect([checkedMode(), hasFocus(modeOption("Bane"))]).toEqual([["Bane"], true]);
  await keyDown(modeOption("Bane"), "ArrowRight");
  expect([checkedMode(), hasFocus(modeOption("No boon or bane"))]).toEqual([["No boon or bane"], true]);
  await keyDown(modeOption("No boon or bane"), "ArrowLeft");
  expect([checkedMode(), tabbable(), hasFocus(modeOption("Bane"))]).toEqual([["Bane"], ["Bane"], true]);
  await keyDown(modeOption("Bane"), "ArrowUp");
  expect(checkedMode()).toEqual(["Boon"]);
});

test("Space chooses the focused option of the next roll, and another key changes nothing", async () => {
  await mount([asta]);
  modeOption("Bane")!.focus();
  await keyDown(modeOption("Bane"), "a");
  expect(checkedMode()).toEqual(["No boon or bane"]);
  await keyDown(modeOption("Bane"), " ");
  expect([checkedMode(), tabbable()]).toEqual([["Bane"], ["Bane"]]);
});

test.each([
  ["ArrowRight", true],
  ["ArrowLeft", true],
  ["ArrowDown", true],
  ["ArrowUp", true],
  [" ", true],
  ["a", false],
  ["Tab", false],
])("the key %p on the choice of the next roll keeps the browser from reacting to it: %p", async (key, prevented) => {
  await mount([asta]);
  expect(await keyDown(modeOption("Boon"), key)).toBe(prevented);
});

test("a segmented choice with a value that is no option shows none as chosen and leaves the first one reachable by Tab", () => {
  const options = [
    { value: "a", label: "A" },
    { value: "b", label: "B" },
    { value: "c", label: "C" },
  ];
  render(<SegmentedChoice label="Letters" options={options} value="z" onChange={() => {}} />);
  const shown = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="radio"]'), (radio) => [radio.tabIndex, radio.getAttribute("aria-checked"), radio.dataset.state]);
  expect(shown).toEqual([
    [0, "false", "inactive"],
    [-1, "false", "inactive"],
    [-1, "false", "inactive"],
  ]);
});

test("the skills stand under Core, Weapon and Secondary skills, each group in saved order", async () => {
  const bows = { ...sneaking, name: "Bows", attribute: "AGL" as const, value: 12 };
  const juggling = { ...sneaking, name: "Juggling", value: 8 };
  await mount([withSkills(bows, sneaking, juggling)]);
  const groups = Array.from(rollSection()!.querySelectorAll("h3"), (heading) => [
    heading.textContent,
    Array.from(heading.nextElementSibling!.querySelectorAll('button[aria-label^="Roll "]'), (button) => button.getAttribute("aria-label")),
  ]);
  expect(groups).toEqual([
    ["Core skills", ["Roll Sneaking (14)"]],
    ["Weapon skills", ["Roll Bows (12)"]],
    ["Secondary skills", ["Roll Juggling (8)"]],
  ]);
});

test("a click on a skill row sends the skill's index in the whole list, not in its group", async () => {
  answerRolls("success");
  const bows = { ...sneaking, name: "Bows", attribute: "AGL" as const, value: 12 };
  const juggling = { ...sneaking, name: "Juggling", value: 8 };
  await mount([withSkills(bows, sneaking, juggling)]);
  await click(named("Roll Sneaking (14)"));
  await click(named("Roll Juggling (8)"));
  expect(rolls()).toStrictEqual([
    { kind: "skill", skillIndex: 1 },
    { kind: "skill", skillIndex: 2 },
  ]);
});

test("the title Skills is for screen readers only and still names its section, while Abilities and the group headings show", async () => {
  await mount([asta]);
  const sections = Array.from(sheet()!.querySelectorAll("section"), (section) => {
    const heading = document.getElementById(section.getAttribute("aria-labelledby") ?? "");
    return [heading?.tagName, heading?.textContent, heading?.className];
  });
  expect(sections).toEqual([
    ["H2", "Quick changes", "sr-only"],
    ["H2", "Skills", "sr-only"],
    ["H2", "Abilities", ""],
  ]);
  const groups = Array.from(sheet()!.querySelectorAll("h3"), (heading) => [heading.textContent, heading.className]);
  expect(groups).toEqual([
    ["Core skills", ""],
    ["Innate abilities", ""],
    ["Heroic abilities", ""],
  ]);
});

test("a group without skills has no heading", async () => {
  await mount([withSkills({ ...sneaking, name: "Juggling" })]);
  expect(Array.from(rollSection()!.querySelectorAll("h3"), (heading) => heading.textContent)).toEqual(["Secondary skills"]);
});

test("without skills the roll section points to the page and has no Roll button", async () => {
  await mount([withSkills()]);
  expect([rollSection()?.textContent?.includes("No skills yet. Add them on the Dragonbane page."), rollButtons().length]).toEqual([true, 0]);
});

test("a pushed skill value changes the row and the button's name", async () => {
  await mount([asta]);
  act(() => sdk.push({ type: "character", character: withSkills({ ...sneaking, value: 15 }), active: true }));
  expect([skillRows(), rollNames()]).toEqual([["Sneaking bane from Dazed 15"], ["Roll Sneaking (15)"]]);
});

test("Roll sends only the skill's index, no value, name or mode, then says what it rolled", async () => {
  answerRolls("failure");
  await mount([withSkills(sneaking, awareness)]);
  await click(named("Roll Awareness (9)"));
  expect(rolls()).toStrictEqual([{ kind: "skill", skillIndex: 1 }]);
  expect(rollStatus()).toBe("Rolled Awareness (14): 17 · Failure");
});

test("the result names the skill, the value the server rolled against, the die and the outcome", async () => {
  sdk.answers.roll = async () => ({ value: 14, rolls: [17], keptIndex: 0, outcome: "failure" });
  await mount([asta]);
  expect(rollStatus()).toBe("");
  await click(named("Roll Sneaking (14)"));
  expect(rollStatus()).toBe("Rolled Sneaking (14): 17 · Failure");
});

test("the result shows the value from the server's answer, not the one on the sheet", async () => {
  sdk.answers.roll = async () => ({ value: 13, rolls: [5], keptIndex: 0, outcome: "success" });
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  expect(rollStatus()).toBe("Rolled Sneaking (13): 5 · Success");
});

test("with a bane the result shows the die that was kept, not the first one", async () => {
  sdk.answers.roll = async () => ({ value: 14, mode: "bane", rolls: [3, 17], keptIndex: 1, outcome: "failure" });
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  expect(rollStatus()).toBe("Rolled Sneaking (14): 17 · Failure");
});

test("the result stands in a frame of the host's card, and without a result the status is there, empty and unframed", async () => {
  answerRolls("success");
  await mount([asta]);
  const frame = () => valueField()!.querySelector('[role="status"]')!.parentElement!;
  expect([rollStatus(), frame().className, frame().style.padding]).toEqual(["", "", ""]);
  await click(named("Roll Sneaking (14)"));
  expect([frame().className, frame().style.padding]).toEqual(["rounded-md border bg-card", "8px 10px"]);
});

test.each([
  ["Boon", "boon"],
  ["Bane", "bane"],
] as const)("with %s chosen Roll sends mode %s, and after the roll the choice is back to none", async (text, mode) => {
  answerRolls("success");
  await mount([asta]);
  await click(modeOption(text));
  expect(checkedMode()).toEqual([text]);
  await click(named("Roll Sneaking (14)"));
  expect(rolls()).toStrictEqual([{ kind: "skill", skillIndex: 0, mode }]);
  expect([checkedMode(), rollStatus()]).toEqual([["No boon or bane"], "Rolled Sneaking (14): 7 · Success"]);
});

test.each([
  ["dragon", "Rolled Sneaking (14): 1 · Dragon · ◆ marked for advancement"],
  ["demon", "Rolled Sneaking (14): 20 · Demon · ◆ marked for advancement"],
] as const)("a %s says the skill is marked for advancement, with the diamond hidden from a screen reader", async (outcome, status) => {
  answerRolls(outcome);
  await mount([withSkills(awareness, sneaking)]);
  await click(named("Roll Sneaking (14)"));
  expect([rolls(), rollStatus()]).toEqual([[{ kind: "skill", skillIndex: 1 }], status]);
  const hidden = Array.from(valueField()!.querySelectorAll('[role="status"] [aria-hidden="true"]'), (element) => element.textContent);
  expect(hidden).toEqual(["◆"]);
});

test.each(["success", "failure"] as const)("a %s is not marked for advancement", async (outcome) => {
  answerRolls(outcome);
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  expect([rollStatus()?.includes("◆"), rollStatus()?.includes("marked for advancement")]).toEqual([false, false]);
});

test("a skill name is shown trimmed, and a blank one as an unnamed skill that rolls as a check", async () => {
  await mount([withSkills({ ...sneaking, name: "  Sneaking " }, { ...awareness, name: "   " })]);
  expect([skillRows(), rollNames()]).toEqual([
    ["Sneaking bane from Dazed 14", "Unnamed skill 9"],
    ["Roll Sneaking (14)", "Roll unnamed skill (9)"],
  ]);
  answerRolls("success");
  await click(named("Roll Sneaking (14)"));
  expect(rollStatus()).toBe("Rolled Sneaking (14): 7 · Success");
  await click(named("Roll unnamed skill (9)"));
  expect(rollStatus()).toBe("Rolled a check (14): 7 · Success");
  answerRolls("dragon");
  await click(named("Roll unnamed skill (9)"));
  expect(rolls()).toStrictEqual([
    { kind: "skill", skillIndex: 0 },
    { kind: "skill", skillIndex: 1 },
    { kind: "skill", skillIndex: 1 },
  ]);
  expect(rollStatus()).toBe("Rolled a check (14): 1 · Dragon · ◆ marked for advancement");
});

test("a skill marked for advancement shows the diamond in its row and says so in its description, and a push marks or clears it without reloading", async () => {
  await mount([withSkills(sneaking, { ...awareness, advancement: true })]);
  const diamonds = () => rollButtons().map((button) => button.querySelector('[aria-hidden="true"].text-amber-500')?.textContent);
  expect([skillRows(), rollNames(), diamonds()]).toEqual([
    ["Sneaking bane from Dazed 14", "Awareness ◆ marked for advancement 9"],
    ["Roll Sneaking (14)", "Roll Awareness (9)"],
    [undefined, "◆"],
  ]);
  expect(rollButtons().map(describedBy)).toEqual(["Rolls go to: #General / bane from Dazed", "Rolls go to: #General / marked for advancement"]);
  act(() => sdk.push({ type: "character", character: withSkills({ ...sneaking, advancement: true }, awareness), active: true }));
  expect([skillRows(), diamonds()]).toEqual([
    ["Sneaking bane from Dazed ◆ marked for advancement 14", "Awareness 9"],
    ["◆", undefined],
  ]);
  expect(rollButtons().map(describedBy)).toEqual(["Rolls go to: #General / marked for advancement / bane from Dazed", "Rolls go to: #General"]);
});

test("a second Roll before the answer sends nothing; the buttons are marked disabled, keep the focus and are not dimmed", async () => {
  const finish = holdAnswer("roll", checkResult("success"));
  await mount([asta]);
  await press(named("Roll Sneaking (14)"));
  await click(named("Roll Sneaking (14)"));
  const button = named("Roll Sneaking (14)")!;
  expect([rolls().length, button.getAttribute("aria-disabled"), button.disabled, hasFocus(button), button.style.opacity]).toEqual([1, "true", false, true, ""]);
  await finish();
  expect([button.hasAttribute("aria-disabled"), rollStatus()]).toEqual([false, "Rolled Sneaking (14): 7 · Success"]);
});

test("a roll on its way does not hold up a quick change, and a quick change on its way does not hold up a roll", async () => {
  const finishRoll = holdAnswer("roll", checkResult("success"));
  const finishUpdate = holdAnswer("char.update", { ...asta, hp: { current: 8, max: 14 } });
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  await click(named("HP −1"));
  expect([rolls().length, updates().length]).toEqual([1, 1]);
  await finishRoll();
  await click(named("HP −1"));
  await click(named("Roll Sneaking (14)"));
  expect([rolls().length, updates().length]).toEqual([2, 1]);
  await finishUpdate();
});

test("a refused roll clears the last Rolled line, shows the server's sentence with its code as an alert in the value field and keeps the choice", async () => {
  let refuse = false;
  sdk.answers.roll = () => (refuse ? Promise.reject(new Error(NO_WRITE)) : Promise.resolve(checkResult("failure")));
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  expect(rollStatus()).toBe("Rolled Sneaking (14): 17 · Failure");
  refuse = true;
  await click(modeOption("Bane"));
  await click(named("Roll Sneaking (14)"));
  expect([alerts(), checkedMode(), rollStatus()]).toEqual([[`Not rolled: ${NO_WRITE}`], ["Bane"], ""]);
  expect(sheetText()).not.toContain("Not saved");
});

test("a refused quick change shows no Not rolled line", async () => {
  sdk.answers["char.update"] = () => Promise.reject(new Error("Character not found."));
  await mount([asta]);
  await click(named("HP +1"));
  expect([alerts(), sheetText().includes("Not rolled")]).toEqual([["Not saved: Character not found."], false]);
});

test("a refused quick change and a refused roll each show their own alert, after the status in the value field", async () => {
  sdk.answers["char.update"] = () => Promise.reject(new Error("Character not found."));
  sdk.answers.roll = () => Promise.reject(new Error(NO_WRITE));
  await mount([asta]);
  await click(named("HP +1"));
  await click(named("Roll Sneaking (14)"));
  expect(alerts()).toEqual(["Not saved: Character not found.", `Not rolled: ${NO_WRITE}`]);
  const status = valueField()!.querySelector('[role="status"]')!;
  const follows = Array.from(valueField()!.querySelectorAll('[role="alert"]'), (alert) => Boolean(status.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING));
  expect(follows).toEqual([true, true]);
  expect(Array.from(sheet()!.querySelectorAll('[role="alert"]')).length).toBe(2);
});

test.each([
  ["a push", () => act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId: brann.id }))],
  ["the choice", () => choose(labelled("Active character")!, brann.id)],
])("another character shown after %s has neither the old Not rolled line nor the old Rolled line", async (_how, switchToBrann) => {
  let refuse = true;
  sdk.answers.roll = () => (refuse ? Promise.reject(new Error(NO_WRITE)) : Promise.resolve(checkResult("success")));
  await mount([asta, brann]);
  await click(named("Roll Sneaking (14)"));
  expect(rollAlert()).toBe(`Not rolled: ${NO_WRITE}`);
  await switchToBrann();
  expect([title(), rollAlert()]).toEqual(["Brann", undefined]);
  refuse = false;
  await click(named("Roll Sneaking (14)"));
  expect(rollStatus()).toBe("Rolled Sneaking (14): 7 · Success");
  await act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId: asta.id }));
  expect([title(), rollStatus()]).toEqual(["Asta", ""]);
});

test("another character shown has no typed pool value of the one before", async () => {
  await mount([asta, { ...brann, hp: { current: 2, max: 14 } }]);
  await typeInto(labelled("HP"), "7");
  await act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId: brann.id }));
  expect([title(), labelled("HP")!.value]).toEqual(["Brann", "2"]);
});

test.each([
  ["a text channel", GENERAL.id, "Rolls go to: #General"],
  ["a voice channel", GENERAL_VOICE.id, "Rolls go to: General Voice (voice chat)"],
  ["a channel the store does not list", 99, "Rolls go to: the open channel"],
])("with %s open the line above the buttons says where the roll goes, and each button points to it", async (_what, channelId, line) => {
  sdk.selectedChannelId = channelId;
  await mount([withSkills(sneaking, awareness)]);
  expect(rollButtons().map(describedBy)).toEqual([`${line} / bane from Dazed`, line]);
  expect(sheetText().includes(line)).toBe(true);
  await click(named("Roll Sneaking (14)"));
  expect(rolls().length).toBe(1);
});

test("with no channel open the line says to open one, and every Roll button is dimmed, marked disabled and sends nothing", async () => {
  sdk.selectedChannelId = undefined;
  await mount([withSkills(sneaking, awareness)]);
  expect(rollButtons().map(describedBy)).toEqual(["No channel is open: open a text channel to roll. / bane from Dazed", "No channel is open: open a text channel to roll."]);
  expect(rollButtons().map((button) => [button.getAttribute("aria-disabled"), button.style.opacity, button.disabled])).toEqual([
    ["true", "0.5", false],
    ["true", "0.5", false],
  ]);
  await click(named("Roll Sneaking (14)"));
  await click(named("Roll Awareness (9)"));
  expect(rolls()).toEqual([]);
});

test("a locked click after the channel closes leaves the status line as it was", async () => {
  answerRolls("success");
  await mount([withSkills(sneaking)]);
  await click(named("Roll Sneaking (14)"));
  expect([rollStatus(), rolls().length]).toEqual(["Rolled Sneaking (14): 7 · Success", 1]);
  sdk.selectedChannelId = undefined;
  act(() => sdk.push({ type: "character", character: withSkills(sneaking), active: true }));
  expect(named("Roll Sneaking (14)")?.getAttribute("aria-disabled")).toBe("true");
  await click(named("Roll Sneaking (14)"));
  expect([rollStatus(), rolls().length]).toEqual(["Rolled Sneaking (14): 7 · Success", 1]);
});

test("the plugin registers the voice sheet beside camera and screen share", () => {
  expect(components[PluginSlot.VOICE_CONTROLS]).toEqual([VoiceSheet]);
});

test("the plugin registers the check card under the component name the server sends", () => {
  expect(messageComponents[CHECK_ROLL_COMPONENT] === CheckRoll).toBe(true);
});

const NO_PUSH = "ROLL_NO_PUSH: There is no failed roll to push. Roll a skill first.";
const PUSH_TAKEN = "ROLL_PUSH_TAKEN: That condition is already active. Choose another one.";
const ALL_ACTIVE = "All conditions are active, so this roll cannot be pushed.";
const NO_DEMON_PUSH = "A Demon cannot be pushed.";
const PUSH_PROMPT = "Push the roll and take a condition:";

const pushGroup = () => valueField()?.querySelector('[role="group"]') ?? undefined;
const hasPushGroup = () => pushGroup() !== undefined;
/** the visible sentence the group is named by */
const pushLabel = () => document.getElementById(pushGroup()?.getAttribute("aria-labelledby") ?? "")?.textContent;
const pushButtons = () => Array.from(pushGroup()?.querySelectorAll<HTMLButtonElement>("button") ?? []);
const pushNames = () => pushButtons().map((button) => button.textContent);
/** the offer's button for a condition */
const pushWith = (name: string) => pushButtons().find((button) => button.textContent === name);
const pushes = () => rolls().filter((payload) => (payload as { kind: string }).kind === "push");
/** skill rolls fail, pushes show `outcome` */
const answerFailThenPush = (outcome: CheckOutcome) =>
  (sdk.answers.roll = async (payload) => checkResult((payload as { kind: string }).kind === "push" ? outcome : "failure"));
/** a failed roll of Sneaking, then pushes answered with `outcome` */
async function failSneaking(character: CharacterView = asta, outcome: CheckOutcome = "success") {
  answerFailThenPush(outcome);
  await mount([character]);
  await click(named("Roll Sneaking (14)"));
}

test("after a failed roll the result offers a push: a group named by its sentence with one outline button per condition not active, in order and named as shown", async () => {
  answerRolls("failure");
  await mount([asta]);
  expect(hasPushGroup()).toBe(false);
  await click(named("Roll Sneaking (14)"));
  expect([pushLabel(), sheetText().includes(NO_DEMON_PUSH)]).toEqual([PUSH_PROMPT, false]);
  // Asta is dazed already.
  expect(pushButtons().map((button) => [button.textContent, button.dataset.variant, button.getAttribute("aria-label"), button.hasAttribute("aria-disabled")])).toEqual([
    ["Exhausted", "outline", null, false],
    ["Sickly", "outline", null, false],
    ["Angry", "outline", null, false],
    ["Scared", "outline", null, false],
    ["Disheartened", "outline", null, false],
  ]);
  const frame = valueField()!.querySelector('[role="status"]')!.parentElement!;
  expect(frame.querySelector('[role="group"]') !== null).toBe(true);
});

test("a condition button sends exactly the push with it, a second click before the answer sends nothing, and the answer says what was pushed and ends the offer", async () => {
  await failSneaking();
  const finish = holdAnswer("roll", { value: 14, rolls: [4], keptIndex: 0, outcome: "success" });
  await press(pushWith("Angry"));
  await click(pushWith("Angry"));
  await click(pushWith("Scared"));
  const button = pushWith("Angry")!;
  expect([rolls(), button.getAttribute("aria-disabled"), button.disabled, hasFocus(button), button.style.opacity]).toStrictEqual([
    [{ kind: "skill", skillIndex: 0 }, { kind: "push", condition: "angry" }],
    "true",
    false,
    true,
    "",
  ]);
  await finish();
  expect([rollStatus(), hasPushGroup(), sheetText().includes(ALL_ACTIVE)]).toEqual(["Pushed Sneaking, took Angry: 4 · Success", false, false]);
});

test.each([
  ["failure", "Pushed Sneaking, took Angry: 17 · Failure"],
  ["dragon", "Pushed Sneaking, took Angry: 1 · Dragon · ◆ marked for advancement"],
  ["demon", "Pushed Sneaking, took Angry: 20 · Demon · ◆ marked for advancement"],
] as const)("a pushed %s says so, and a pushed roll is not offered again nor called a Demon that cannot be pushed", async (outcome, status) => {
  await failSneaking(asta, outcome);
  await click(pushWith("Angry"));
  expect([rollStatus(), hasPushGroup(), sheetText().includes(NO_DEMON_PUSH)]).toEqual([status, false, false]);
});

test("a push rolled with a bane shows the die it kept, not the first one", async () => {
  await failSneaking();
  sdk.answers.roll = async () => ({ value: 14, mode: "bane", rolls: [3, 17], keptIndex: 1, outcome: "failure" });
  await click(pushWith("Angry"));
  expect(rollStatus()).toBe("Pushed Sneaking, took Angry: 17 · Failure");
});

test("a skill without a name is pushed as a check", async () => {
  answerFailThenPush("success");
  await mount([withSkills({ ...sneaking, name: "  " })]);
  await click(named("Roll unnamed skill (14)"));
  expect(pushLabel()).toBe(PUSH_PROMPT);
  await click(pushWith("Scared"));
  expect([pushes(), rollStatus()]).toEqual([[{ kind: "push", condition: "scared" }], "Pushed a check, took Scared: 7 · Success"]);
});

test.each([
  ["success", false],
  ["dragon", false],
  ["demon", true],
] as const)("after a %s there is no push to offer, and only a Demon is said to be one that cannot be pushed (%p)", async (outcome, saysDemon) => {
  answerRolls(outcome);
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  expect([hasPushGroup(), pushButtons().length, sheetText().includes(ALL_ACTIVE), valueField()!.textContent!.includes(NO_DEMON_PUSH)]).toEqual([false, 0, false, saysDemon]);
});

test("the next Roll takes the Demon sentence away at once", async () => {
  answerRolls("demon");
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  expect(sheetText().includes(NO_DEMON_PUSH)).toBe(true);
  const finish = holdAnswer("roll", checkResult("success"));
  await click(named("Roll Sneaking (14)"));
  expect(sheetText().includes(NO_DEMON_PUSH)).toBe(false);
  await finish();
  expect([sheetText().includes(NO_DEMON_PUSH), rollStatus()]).toEqual([false, "Rolled Sneaking (14): 7 · Success"]);
});

test("with all six conditions active a failed roll says it cannot be pushed instead of offering it", async () => {
  const conditions = { exhausted: true, sickly: true, dazed: true, angry: true, scared: true, disheartened: true };
  await failSneaking({ ...asta, conditions });
  expect([hasPushGroup(), pushButtons().length, valueField()?.textContent?.includes(ALL_ACTIVE)]).toEqual([false, 0, true]);
});

test("the offer stays locked while the next Roll is on its way, and a success leaves none", async () => {
  await failSneaking();
  const finish = holdAnswer("roll", checkResult("success"));
  await click(named("Roll Sneaking (14)"));
  await click(pushWith("Angry"));
  expect([pushWith("Angry")?.getAttribute("aria-disabled"), pushes().length]).toEqual(["true", 0]);
  await finish();
  expect([hasPushGroup(), rollStatus()]).toEqual([false, "Rolled Sneaking (14): 7 · Success"]);
});

test("a second failed roll offers the push afresh", async () => {
  await failSneaking();
  await click(named("Roll Sneaking (14)"));
  expect([hasPushGroup(), pushNames().length, rolls().length]).toEqual([true, 5, 2]);
});

test.each([
  ["a push", () => act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId: brann.id }))],
  ["the choice", () => choose(labelled("Active character")!, brann.id)],
])("another character shown after %s has no offer to push", async (_how, switchToBrann) => {
  answerRolls("failure");
  await mount([asta, brann]);
  await click(named("Roll Sneaking (14)"));
  expect(hasPushGroup()).toBe(true);
  await switchToBrann();
  expect([title(), hasPushGroup()]).toEqual(["Brann", false]);
  await act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId: asta.id }));
  expect([title(), hasPushGroup()]).toEqual(["Asta", false]);
});

test("a push refused with ROLL_NO_PUSH ends the offer and says why", async () => {
  await failSneaking();
  sdk.answers.roll = () => Promise.reject(new Error(NO_PUSH));
  await click(pushWith("Angry"));
  expect([hasPushGroup(), rollAlert(), rollStatus()]).toEqual([false, `Not rolled: ${NO_PUSH}`, ""]);
});

test("a push refused with ROLL_NO_PUSH in German ends the offer too, as it arrives between a change of language and the server reading it", async () => {
  const german = "ROLL_NO_PUSH: Es gibt keinen misslungenen Wurf zum Strapazieren. Würfle zuerst eine Fertigkeit.";
  await failSneaking();
  sdk.answers.roll = () => Promise.reject(new Error(german));
  await click(pushWith("Angry"));
  expect([hasPushGroup(), rollAlert()]).toEqual([false, `Not rolled: ${german}`]);
});

test.each([
  NO_WRITE,
  PUSH_TAKEN,
  "ROLL_PUSH_TAKEN: Dieser Zustand ist schon aktiv. Wähle einen anderen.",
  `Error: ${NO_PUSH}`,
  "Error: ROLL_NO_PUSH: Es gibt keinen misslungenen Wurf zum Strapazieren. Würfle zuerst eine Fertigkeit.",
])("a push refused with another sentence (%s) keeps the offer and says why below it", async (message) => {
  await failSneaking();
  sdk.answers.roll = () => Promise.reject(new Error(message));
  await click(pushWith("Angry"));
  const alert = valueField()!.querySelector('[role="alert"]')!;
  expect([hasPushGroup(), rollAlert(), Boolean(pushGroup()!.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING)]).toEqual([
    true,
    `Not rolled: ${message}`,
    true,
  ]);
  sdk.answers.roll = async () => checkResult("failure");
  await click(pushWith("Angry"));
  expect([pushes().length, rollAlert(), rollStatus()]).toEqual([2, undefined, "Pushed Sneaking, took Angry: 17 · Failure"]);
});

test("a character push that makes a condition active takes its button out of the offer, and the others still push", async () => {
  await failSneaking();
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: { ...asta.conditions, scared: true } }, active: true }));
  expect(pushNames()).toEqual(["Exhausted", "Sickly", "Angry", "Disheartened"]);
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: { ...asta.conditions, scared: true, angry: true } }, active: true }));
  expect([pushNames(), pushWith("Angry") === undefined]).toEqual([["Exhausted", "Sickly", "Disheartened"], true]);
  await click(pushWith("Sickly"));
  expect(pushes()).toEqual([{ kind: "push", condition: "sickly" }]);
});

test("with the offer shown, its condition buttons stand in the value field, after the toggles and before the rolls", async () => {
  sdk.hotkeysEnabled = true;
  answerRolls("failure");
  await mount([asta, brann]);
  await click(named("Roll Sneaking (14)"));
  const controls = Array.from(sheet()!.querySelectorAll<HTMLInputElement>("input, select, textarea, button"));
  const usable = controls.filter((control) => !control.disabled && !control.readOnly);
  const nameOf = (control: HTMLElement) =>
    control.getAttribute("aria-label") ?? sheet()!.querySelector(`label[for="${control.id}"]`)?.textContent ?? control.textContent;
  expect(usable.map(nameOf)).toEqual([
    "Deutsch",
    "English",
    "Active character",
    "Rest",
    "HP −1",
    "HP",
    "HP +1",
    "WP −1",
    "WP",
    "WP +1",
    ...CONDITION_NAMES,
    "Exhausted",
    "Sickly",
    "Angry",
    "Scared",
    "Disheartened",
    "Skills",
    "Fight",
    "Gear",
    "Notes",
    "No boon or bane",
    "Boon",
    "Bane",
    "Roll Sneaking (14)",
    "Card: Sneaking",
    "Card: Night eyes",
    "Use Steady hand (3 WP)",
    "Card: Steady hand",
    "Open the Dragonbane page",
    "Not bound",
  ]);
});

test("after a push the condition's toggle shows the value the character push brings", async () => {
  await failSneaking();
  await click(pushWith("Angry"));
  expect(pressed("Angry")).toBe("false");
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: { ...asta.conditions, angry: true } }, active: true }));
  expect([pressed("Angry"), pressed("Dazed"), rollStatus()]).toEqual(["true", "true", "Pushed Sneaking, took Angry: 7 · Success"]);
});

const ALL_CONDITIONS = { exhausted: true, sickly: true, dazed: true, angry: true, scared: true, disheartened: true };
const NO_CONDITIONS = { exhausted: false, sickly: false, dazed: false, angry: false, scared: false, disheartened: false };
const RESULT_HINT = "The result of your roll shows here.";

const rollSneaking = () => click(named("Roll Sneaking (14)"));
async function rollAs(outcome: CheckOutcome, conditions = asta.conditions) {
  answerRolls(outcome);
  await mount([{ ...asta, conditions }]);
  await rollSneaking();
}
async function refuseRoll() {
  sdk.answers.roll = () => Promise.reject(new Error(NO_WRITE));
  await rollSneaking();
}
async function refuseSave() {
  sdk.answers["char.update"] = () => Promise.reject(new Error("Character not found."));
  await click(named("HP +1"));
}

type RollCase = { name: string; reach: () => Promise<unknown>; status: string; offers?: number; says?: string; alerts?: number; hint?: boolean };

/** every state the end of the value field can be in, each with what it shows there */
const ROLL_CASES: RollCase[] = [
  { name: "no roll", reach: () => mount([asta]), status: "", hint: true },
  {
    name: "no roll and no open channel",
    reach: () => {
      sdk.selectedChannelId = undefined;
      return mount([asta]);
    },
    status: "",
    hint: true,
  },
  {
    name: "a first roll on its way",
    reach: async () => {
      holdAnswer("roll", checkResult("success"));
      await mount([asta]);
      await rollSneaking();
    },
    status: "",
  },
  { name: "a success", reach: () => rollAs("success"), status: "Rolled Sneaking (14): 7 · Success" },
  { name: "a Dragon", reach: () => rollAs("dragon"), status: "Rolled Sneaking (14): 1 · Dragon · ◆ marked for advancement" },
  { name: "a Demon", reach: () => rollAs("demon"), status: "Rolled Sneaking (14): 20 · Demon · ◆ marked for advancement", says: NO_DEMON_PUSH },
  { name: "a failure with six free conditions", reach: () => rollAs("failure", NO_CONDITIONS), status: "Rolled Sneaking (14): 17 · Failure", offers: 6 },
  { name: "a failure with one free condition", reach: () => rollAs("failure", { ...ALL_CONDITIONS, angry: false }), status: "Rolled Sneaking (14): 17 · Failure", offers: 1 },
  { name: "a failure with no free condition", reach: () => rollAs("failure", ALL_CONDITIONS), status: "Rolled Sneaking (14): 17 · Failure", says: ALL_ACTIVE },
  {
    name: "a push on its way",
    reach: async () => {
      await failSneaking();
      holdAnswer("roll", checkResult("success"));
      await click(pushWith("Angry"));
    },
    status: "",
    offers: 5,
  },
  {
    name: "a pushed roll",
    reach: async () => {
      await failSneaking();
      await click(pushWith("Angry"));
    },
    status: "Pushed Sneaking, took Angry: 7 · Success",
  },
  {
    name: "a refused push",
    reach: async () => {
      await failSneaking();
      sdk.answers.roll = () => Promise.reject(new Error(PUSH_TAKEN));
      await click(pushWith("Angry"));
    },
    status: "",
    offers: 5,
    alerts: 1,
  },
  {
    name: "a push refused because there is none",
    reach: async () => {
      await failSneaking();
      sdk.answers.roll = () => Promise.reject(new Error(NO_PUSH));
      await click(pushWith("Angry"));
    },
    status: "",
    alerts: 1,
  },
  {
    name: "a refused roll",
    reach: async () => {
      await mount([asta]);
      await refuseRoll();
    },
    status: "",
    alerts: 1,
  },
  {
    name: "a refused save",
    reach: async () => {
      await mount([asta]);
      await refuseSave();
    },
    status: "",
    alerts: 1,
  },
  {
    name: "a refused save and a refused roll",
    reach: async () => {
      await mount([asta]);
      await refuseSave();
      await refuseRoll();
    },
    status: "",
    alerts: 2,
  },
];

/** the last part of the value field, where rolls and errors show */
const rollPlace = () => valueField()!.lastElementChild as HTMLElement;
const errorWrap = () => rollPlace().querySelector('[role="alert"]')?.parentElement ?? undefined;

test.each(ROLL_CASES)("with $name the value field ends in one place of the same fixed height, and its parts are the same", async ({ reach }) => {
  await reach();
  expect(Array.from(valueField()!.children).map(partOf)).toEqual([
    "H2",
    "row HP",
    "row WP",
    CONDITION_NAMES.join(" "),
    "status",
  ]);
  const { height, minHeight, maxHeight, overflowY, flexShrink, scrollPaddingBottom } = rollPlace().style;
  expect([height, minHeight, maxHeight, overflowY, flexShrink, scrollPaddingBottom]).toEqual(["8.625rem", "", "", "auto", "0", "4.5rem"]);
  expect(rollPlace().hasAttribute("tabindex")).toBe(false);
});

/** runs `work` with every button's bottom edge and every other element's top edge at these places, as a layout would put them */
async function withEdges(buttonBottom: number, errorTop: number, work: () => Promise<unknown>) {
  const original = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function () {
    return (this.tagName === "BUTTON" ? { bottom: buttonBottom } : { top: errorTop }) as unknown as DOMRect;
  };
  try {
    await work();
  } finally {
    HTMLElement.prototype.getBoundingClientRect = original;
  }
}

test.each([
  ["covered by the error scrolls the fixed place by the covered part", 128, 56],
  ["above the error leaves the fixed place where it is", 60, 0],
])("a refused push whose button is %s, and the sheet does not move", async (_what, buttonBottom, scrolled) => {
  await failSneaking();
  sdk.answers.roll = () => Promise.reject(new Error(NO_WRITE));
  await withEdges(buttonBottom, 72, () => press(pushWith("Disheartened")));
  expect([rollAlert(), hasFocus(pushWith("Disheartened"))]).toEqual([`Not rolled: ${NO_WRITE}`, true]);
  expect([rollPlace().scrollTop, sheet()!.scrollTop]).toEqual([scrolled, 0]);
});

test("a refused save scrolls the fixed place off the focused push button, but not for a focus outside it", async () => {
  let refuse = () => {};
  sdk.answers["char.update"] = () => new Promise((_resolve, reject) => (refuse = () => reject(new Error("Character not found."))));
  await failSneaking();
  await press(named("HP +1"));
  await withEdges(128, 72, () => act(async () => refuse()));
  expect([alerts(), rollPlace().scrollTop]).toEqual([["Not saved: Character not found."], 0]);
  sdk.answers["char.update"] = () => new Promise((_resolve, reject) => (refuse = () => reject(new Error("The plugin is not running."))));
  await click(named("HP +1"));
  await focus(pushWith("Disheartened"));
  await withEdges(128, 72, () => act(async () => refuse()));
  expect([alerts(), rollPlace().scrollTop]).toEqual([["Not saved: The plugin is not running."], 56]);
});

test("an error over the focused push button scrolls the fixed place once, on from where it stands, and nothing around it", async () => {
  const intoView: string[] = [];
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = function () {
    intoView.push(this.tagName);
  };
  try {
    await failSneaking();
    sdk.answers.roll = () => Promise.reject(new Error(NO_WRITE));
    rollPlace().scrollTop = 10;
    await withEdges(128, 72, async () => {
      await press(pushWith("Disheartened"));
      expect([rollPlace().scrollTop, valueField()!.scrollTop, sheet()!.scrollTop, intoView]).toEqual([66, 0, 0, []]);
      rollPlace().scrollTop = 5;
      act(() => sdk.push({ type: "character", character: { ...asta, conditions: { ...asta.conditions, angry: true } }, active: true }));
      holdAnswer("char.update", asta);
      await click(named("HP +1"));
      await click(pushWith("Disheartened"));
    });
    expect([rollPlace().scrollTop, hasFocus(pushWith("Disheartened"))]).toEqual([5, true]);
  } finally {
    HTMLElement.prototype.scrollIntoView = original;
  }
});

test.each(ROLL_CASES)("with $name the status, the offer, the sentences and every alert stand in the fixed place", async ({ reach, status, offers = 0, says, alerts: alertCount = 0 }) => {
  await reach();
  const place = rollPlace();
  expect([place.querySelectorAll('[role="status"]').length, place.querySelector('[role="status"]')?.textContent]).toEqual([1, status]);
  expect([pushButtons().length, place.querySelectorAll('[role="group"] button').length]).toEqual([offers, offers]);
  expect([NO_DEMON_PUSH, ALL_ACTIVE].filter((sentence) => place.textContent!.includes(sentence))).toEqual(says ? [says] : []);
  expect([sheet()!.querySelectorAll('[role="alert"]').length, place.querySelectorAll('[role="alert"]').length]).toEqual([alertCount, alertCount]);
});

test.each(ROLL_CASES)("with $name the errors, if any, stick to the bottom of the fixed place in one wrapper after the result", async ({ reach, alerts: alertCount = 0 }) => {
  await reach();
  const result = rollPlace().querySelector('[role="status"]')!.parentElement!;
  const wrap = errorWrap();
  expect([wrap !== undefined, result.nextElementSibling?.getAttribute("style")?.includes("sticky") ?? false]).toEqual([alertCount > 0, alertCount > 0]);
  if (!wrap) return;
  const { position, bottom, background } = wrap.style;
  expect([position, bottom, background]).toEqual(["sticky", "0px", "var(--background)"]);
  expect([wrap === rollPlace().lastElementChild, wrap.querySelectorAll('[role="alert"]').length]).toEqual([true, alertCount]);
});

test.each(ROLL_CASES)("with $name the empty place says that a result shows there only if nothing else does, and never as a status", async ({ reach, hint = false }) => {
  await reach();
  const hints = Array.from(sheet()!.querySelectorAll("p")).filter((line) => line.textContent === RESULT_HINT);
  expect([hints.length, sheetText().includes(RESULT_HINT)]).toEqual([hint ? 1 : 0, hint]);
  expect(hints.map((line) => [rollPlace().contains(line), line.closest('[role="status"], [role="alert"], [aria-live]') === null, line.hasAttribute("tabindex")])).toEqual(
    hint ? [[true, true, false]] : [],
  );
});

/** the open card's layer */
const cardLayer = () => sheet()?.querySelector<HTMLElement>('[role="region"]') ?? undefined;
const cardAction = () => cardLayer()?.querySelectorAll<HTMLButtonElement>("button")[1];
const backButton = () => cardLayer()?.querySelector("button") ?? undefined;
const focusedName = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;
/** Escape as Radix hands it to the sheet before closing it; says whether the sheet stays open */
async function pressSheetEscape() {
  const event = new Event("keydown", { cancelable: true });
  await act(async () => ui.sheetEscape?.(event));
  return event.defaultPrevented;
}
const bows = { ...asta.skills[0]!, name: "Bows", value: 12 };

test("each row ends with a button for its card, after the roll and after Use, as wide as an icon button and no higher than its row", async () => {
  await mount([asta]);
  const rows = Array.from(sheet()!.querySelectorAll("li"), (row) => Array.from(row.querySelectorAll("button"), (button) => button.getAttribute("aria-label")));
  expect(rows).toEqual([["Roll Sneaking (14)", "Card: Sneaking"], ["Card: Night eyes"], ["Use Steady hand (3 WP)", "Card: Steady hand"]]);
  const { style, dataset, parentElement } = named("Card: Sneaking")!;
  expect([style.width, style.height, style.alignSelf, style.flexGrow, dataset.variant, dataset.size, parentElement?.tagName]).toEqual(["36px", "auto", "stretch", "0", "ghost", "sm", "LI"]);
});

test("a click on the row rolls and opens no card", async () => {
  answerRolls("success");
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  expect([rolls().length, cardLayer() === undefined]).toEqual([1, true]);
});

test("the card button puts the card in the place of everything below the channel line, with the focus on its title", async () => {
  await mount([asta, brann]);
  await press(named("Card: Sneaking"));
  expect(parts().map((part) => part.getAttribute("aria-label") ?? part.querySelector("h2, label, [role='radiogroup']")?.textContent ?? part.textContent)).toEqual([
    "Asta",
    "Active character",
    "Quick changes",
    "SkillsFightGearNotes",
    "No boon or baneBoonBane",
    "Card",
  ]);
  expect([backButton()?.textContent, focusedName(), document.activeElement?.tagName]).toEqual(["Back", "Sneaking", "H3"]);
  expect(cardLayer()!.textContent).toContain("Skill · AGL");
});

test.each([
  ["a skill", "Card: Bows"],
  ["an ability without Use", "Card: Night eyes"],
  ["an ability with Use", "Card: Steady hand"],
])("Back leads from the card of %s to its button in the list", async (_what, name) => {
  await mount([{ ...asta, skills: [asta.skills[0]!, bows] }]);
  await press(named(name));
  await press(backButton());
  expect([cardLayer() === undefined, focusedName(), headings()]).toEqual([true, name, ["Asta", "Quick changes", "Skills", "Abilities"]]);
  expect(pageButton() !== undefined).toBe(true);
});

test("Escape over a typed pool value takes only that back, then closes the card, then the sheet", async () => {
  await mount([asta]);
  await press(named("Card: Sneaking"));
  await typeInto(labelled("HP"), "5");
  const overDraft = await pressSheetEscape();
  await keyDown(labelled("HP"), "Escape");
  const afterDraft = [overDraft, labelled("HP")!.value, cardLayer() !== undefined];
  const overCard = await pressSheetEscape();
  const afterCard = [overCard, cardLayer() === undefined, focusedName(), isOpen()];
  expect([afterDraft, afterCard, await pressSheetEscape()]).toEqual([[true, "9", true], [true, true, "Card: Sneaking", true], false]);
});

test("Escape pressed outside the sheet closes the card and leaves the focus there", async () => {
  await mount([asta]);
  await press(named("Card: Sneaking"));
  const chat = document.createElement("input");
  document.body.append(chat);
  chat.focus();
  expect([await pressSheetEscape(), cardLayer() === undefined, document.activeElement === chat]).toEqual([true, true, true]);
});

test("the card's Roll sends what the row sends, index and mode, and the result and the offer to push show in the value field with the card open", async () => {
  answerRolls("failure");
  await mount([{ ...asta, skills: [asta.skills[0]!, bows] }]);
  await click(modeOption("Bane"));
  await press(named("Card: Bows"));
  expect([cardAction()?.textContent, cardAction()?.dataset.variant, cardAction()?.dataset.size, describedBy(cardAction()!)]).toEqual(["Roll Bows (12)", "default", "sm", "Rolls go to: #General / bane from Dazed"]);
  await press(cardAction());
  expect(rolls()).toStrictEqual([{ kind: "skill", skillIndex: 1, mode: "bane" }]);
  expect([rollStatus(), checkedMode(), hasPushGroup(), cardLayer() !== undefined]).toEqual(["Rolled Bows (14): 17 · Failure", ["No boon or bane"], true, true]);
});

test("the card's Roll is locked and dimmed without a channel and sends nothing", async () => {
  sdk.selectedChannelId = undefined;
  await mount([asta]);
  await press(named("Card: Sneaking"));
  await click(cardAction());
  expect([cardAction()!.getAttribute("aria-disabled"), cardAction()!.style.opacity, rolls()]).toEqual(["true", "0.5", []]);
});

test("the card's Roll is locked while a roll is on its way, not dimmed, and keeps the focus", async () => {
  const finish = holdAnswer("roll", checkResult("success"));
  await mount([asta]);
  await press(named("Card: Sneaking"));
  await press(cardAction());
  await press(cardAction());
  expect([rolls().length, cardAction()!.getAttribute("aria-disabled"), cardAction()!.style.opacity, hasFocus(cardAction())]).toEqual([1, "true", "", true]);
  await finish();
  expect(cardAction()!.hasAttribute("aria-disabled")).toBe(false);
});

test("the card's Use spends the WP as the row's does and is locked with too few", async () => {
  answerUpdates({ ...asta, wp: { current: 5, max: 11 } });
  await mount([{ ...asta, wp: { current: 5, max: 11 } }]);
  await press(named("Card: Steady hand"));
  expect([cardAction()?.textContent, cardAction()?.getAttribute("aria-label"), cardAction()?.dataset.variant]).toEqual(["Use · 3 WP", "Use Steady hand (3 WP)", "default"]);
  await click(cardAction());
  await click(cardAction());
  expect([updates(), reading("WP"), cardAction()?.title]).toEqual([[{ characterId: asta.id, patch: { wp: { current: 2 } } }], "WP 2 / 11", "1 more WP needed"]);
});

test("the card's Use is locked while a change is on its way", async () => {
  const finish = holdAnswer("char.update", { ...asta, wp: { current: 8, max: 11 } });
  await mount([asta]);
  await press(named("Card: Steady hand"));
  await click(cardAction());
  const saving = cardAction()!.getAttribute("aria-disabled");
  await finish();
  expect([saving, cardAction()!.hasAttribute("aria-disabled")]).toEqual(["true", false]);
});

test("the card's Roll is as wide as its text, as Use is, and a long name wraps inside the sheet", async () => {
  await mount([asta]);
  await press(named("Card: Sneaking"));
  const { alignSelf, maxWidth, height, padding, whiteSpace, overflowWrap } = cardAction()!.style;
  expect([alignSelf, maxWidth, height, padding, whiteSpace, overflowWrap]).toEqual(["flex-start", "100%", "auto", "6px 12px", "normal", "anywhere"]);
});

test("the card of an ability without whole WP has only Back", async () => {
  await mount([asta]);
  await press(named("Card: Night eyes"));
  expect(Array.from(cardLayer()!.querySelectorAll("button"), (button) => button.textContent)).toEqual(["Back"]);
});

test.each<[string, GameMasterContract["push"]]>([
  ["renamed", { type: "character", character: { ...asta, skills: [{ ...asta.skills[0]!, name: "Awareness" }] }, active: true }],
  ["removed", { type: "character", character: { ...asta, skills: [] }, active: true }],
  ["away with its character, another one being set active", { type: "activeCharacter", userId: 7, characterId: brann.id }],
])("a card whose entry is %s elsewhere closes, and its focus goes to the heading of the list", async (_change, push) => {
  await mount([asta, brann]);
  await press(named("Card: Sneaking"));
  act(() => sdk.push(push));
  // happy-dom focuses any element, a browser only one with a tabindex.
  expect([cardLayer() === undefined, document.activeElement?.tagName, document.activeElement?.getAttribute("tabindex"), focusedName()]).toEqual([true, "H2", "-1", "Skills"]);
});

test("an ability's card hands the focus to the heading Abilities, or to Skills when the last ability is gone", async () => {
  await mount([asta]);
  await press(named("Card: Steady hand"));
  act(() => sdk.push({ type: "character", character: { ...asta, abilities: [asta.abilities[0]!] }, active: true }));
  const oneLeft = focusedName();
  await press(named("Card: Night eyes"));
  act(() => sdk.push({ type: "character", character: { ...asta, abilities: [] }, active: true }));
  expect([oneLeft, focusedName()]).toEqual(["Abilities", "Skills"]);
});

test("the last active character gone, the focus of its card goes to the sheet", async () => {
  await mount([asta]);
  await press(named("Card: Sneaking"));
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  expect([cardLayer() === undefined, document.activeElement === sheet()]).toEqual([true, true]);
});

test("after Back a card that closes on its own leaves the focus in the value field", async () => {
  await mount([asta]);
  await press(named("Card: Steady hand"));
  await press(backButton());
  await press(named("Card: Sneaking"));
  await focus(named("HP +1"));
  act(() => sdk.push({ type: "character", character: { ...asta, skills: [] }, active: true }));
  expect([cardLayer() === undefined, focusedName()]).toEqual([true, "HP +1"]);
});

test("a card that closes on its own leaves the focus in the value field", async () => {
  await mount([asta]);
  await press(named("Card: Sneaking"));
  await focus(named("HP +1"));
  act(() => sdk.push({ type: "character", character: { ...asta, skills: [] }, active: true }));
  expect([cardLayer() === undefined, focusedName()]).toEqual([true, "HP +1"]);
});

test("a changed value of the same skill shows in the open card and on its Roll", async () => {
  await mount([asta]);
  await press(named("Card: Sneaking"));
  act(() => sdk.push({ type: "character", character: { ...asta, skills: [{ ...asta.skills[0]!, value: 15 }] }, active: true }));
  expect([cardLayer()?.querySelector("dd")?.textContent, cardAction()?.textContent, focusedName()]).toEqual(["15", "Roll Sneaking (15)", "Sneaking"]);
});

test("a heroic ability's card holds the active character's skill against the requirement, and a push changes it", async () => {
  const withHunting = (value: number) => ({ ...asta, skills: [{ ...asta.skills[0]!, name: "Hunting & Fishing", value }], abilities: [{ name: "Companion", kind: "heroic" as const, wpCost: "3" }] });
  await mount([withHunting(11)]);
  await press(named("Card: Companion"));
  const requirement = () => cardLayer()?.querySelectorAll("dd")[1]?.textContent;
  const before = requirement();
  act(() => sdk.push({ type: "character", character: withHunting(12), active: true }));
  expect([before, requirement()]).toEqual(["Hunting & Fishing 12 (Asta: 11 ✗not met)", "Hunting & Fishing 12 (Asta: 12 ✓met)"]);
});

test("the sheet opens with the list again after it was closed over a card", async () => {
  await mount([asta]);
  await press(named("Card: Sneaking"));
  await hotkey();
  await hotkey();
  expect([isOpen(), cardLayer() === undefined, named("Card: Sneaking") !== undefined]).toEqual([true, true, true]);
});
