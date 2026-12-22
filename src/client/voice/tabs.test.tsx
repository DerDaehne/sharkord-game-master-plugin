import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { sampleCharacter } from "../sample-character";
import { sdk } from "../sdk-mock";
import { back, card, chosenTab, click, closeStage, focusedName, named, openSheet, panel, press, pressEscape, pressKey, resetStage, sheet, tab, tabs, toggleSheet } from "./stage";

const sword = { name: "Broadsword", grip: "1h" as const, range: "2", damage: "2d6", durability: 15, features: "" };
const asta = sampleCharacter({ active: true, helmet: { name: "Open helm", rating: 2 }, weapons: [sampleCharacter().weapons[0]!, sword] });
const { createRoot } = await import("react-dom/client");
const { TabList } = await import("../sheet/controls");
const brann = sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000002", name: "Brann", active: false });
// Written out: a user's choice is stored under this key.
const STORAGE_KEY = "game-master:voice-tab";

let undo: (() => void)[] = [];

beforeEach(resetStage);
afterEach(() => {
  undo.forEach((step) => step());
  undo = [];
  closeStage();
});

const headings = () => Array.from(panel()?.querySelectorAll("h2") ?? [], (heading) => heading.textContent);
const mode = (text: string) => Array.from(panel()?.querySelectorAll<HTMLElement>('[role="radio"]') ?? []).find((radio) => radio.textContent === text);
const chosenMode = () => panel()?.querySelector('[role="radio"][aria-checked="true"]')?.textContent;
const activate = (characterId: string) => act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId }));

/** As a browser that blocks a site's storage does: merely reaching for it throws. */
function blockStorage() {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
  const get = () => {
    throw new Error("The storage is blocked.");
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get });
  undo.push(() => Object.defineProperty(globalThis, "localStorage", original));
}

test("the named tabs stand in a named list, the chosen one alone in the tab order, and the panel is theirs and named by it", async () => {
  await openSheet([asta]);
  expect(sheet()!.querySelector('[role="tablist"]')?.getAttribute("aria-label")).toBe("Parts of the sheet");
  const shown = () => tabs().map((button) => [button.textContent, button.getAttribute("aria-selected"), button.tabIndex, button.getAttribute("aria-controls") === panel()!.id]);
  const panelName = () => document.getElementById(panel()!.getAttribute("aria-labelledby") ?? "")?.textContent;
  expect([shown(), panelName()]).toEqual([[["Skills", "true", 0, true], ["Fight", "false", -1, true], ["Gear", "false", -1, true], ["Notes", "false", -1, true]], "Skills"]);
  await click(tab("Fight"));
  expect([shown(), panelName()]).toEqual([[["Skills", "false", -1, true], ["Fight", "true", 0, true], ["Gear", "false", -1, true], ["Notes", "false", -1, true]], "Fight"]);
});

test("the arrow keys change the tab and take the focus along, round from either end", async () => {
  await openSheet([asta]);
  tab("Skills")!.focus();
  const seen: unknown[] = [];
  for (const key of ["ArrowRight", "ArrowLeft", "ArrowLeft", "ArrowRight"]) {
    await pressKey(document.activeElement as HTMLElement, key);
    seen.push([chosenTab(), focusedName()]);
  }
  expect(seen).toEqual([["Fight", "Fight"], ["Skills", "Skills"], ["Notes", "Notes"], ["Skills", "Skills"]]);
});

test("Skills holds the skills and abilities, Fight neither of them", async () => {
  await openSheet([asta]);
  expect(headings()).toEqual(["Skills", "Abilities"]);
  await click(tab("Fight"));
  expect(headings()).toEqual(["Fight"]);
});

test("the choice of the next roll and the channel line stand first in Skills and Fight, and the choice stays over a change of tab", async () => {
  await openSheet([asta]);
  const first = () => panel()!.firstElementChild!.lastElementChild!.textContent;
  await click(mode("Boon"));
  const inSkills = [first(), chosenMode()];
  await click(tab("Fight"));
  const inFight = [first(), chosenMode()];
  await click(tab("Skills"));
  expect([inSkills, inFight, chosenMode()]).toEqual([["Rolls go to: #General", "Boon"], ["Rolls go to: #General", "Boon"], "Boon"]);
  await click(named("Roll Sneaking (14)"));
  expect(sdk.payloads.at(-1)).toStrictEqual({ kind: "skill", skillIndex: 0, mode: "boon" });
});

test("the chosen tab is still chosen after closing the sheet, after a reload and with another character", async () => {
  await openSheet([asta, brann]);
  await click(tab("Fight"));
  await toggleSheet();
  await toggleSheet();
  const reopened = chosenTab();
  await openSheet([asta, brann]);
  const reloaded = chosenTab();
  await activate(brann.id);
  expect([reopened, reloaded, sheet()!.querySelector("h2")?.textContent, chosenTab()]).toEqual(["Fight", "Fight", "Brann", "Fight"]);
});

test("the chosen tab is stored under its key and read from there", async () => {
  await openSheet([asta]);
  await click(tab("Fight"));
  const stored = localStorage.getItem(STORAGE_KEY);
  localStorage.setItem(STORAGE_KEY, "fight");
  await openSheet([asta]);
  expect([stored, chosenTab()]).toEqual(["fight", "Fight"]);
});

test("a failed roll with its offer to push stays over a change of tab", async () => {
  sdk.answers.roll = async () => ({ value: 14, rolls: [17], keptIndex: 0, outcome: "failure" });
  await openSheet([asta]);
  await click(named("Roll Sneaking (14)"));
  const shown = () => sheet()!.querySelector('[role="status"]')!.parentElement!.textContent;
  const before = shown();
  await click(tab("Fight"));
  expect([before?.includes("17 · Failure"), before?.includes("Angry"), shown()]).toEqual([true, true, before]);
});

test("the chosen tab is still chosen after No character", async () => {
  await openSheet([asta]);
  await click(tab("Fight"));
  await act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId: null }));
  const none = tabs().length;
  await activate(asta.id);
  expect([none, chosenTab()]).toEqual([0, "Fight"]);
});

test.each(["luggage", "", "constructor"])("the stored tab %p, which there is not, gives Skills", async (stored) => {
  localStorage.setItem(STORAGE_KEY, stored);
  await openSheet([asta]);
  expect(chosenTab()).toBe("Skills");
});

test("with the device's storage blocked the sheet opens on Skills, and a chosen tab holds over a change of character", async () => {
  localStorage.setItem(STORAGE_KEY, "fight");
  blockStorage();
  await openSheet([asta, brann]);
  const opened = chosenTab();
  await click(tab("Fight"));
  await activate(brann.id);
  expect([opened, chosenTab()]).toEqual(["Skills", "Fight"]);
});

const CARDS = [
  ["Skills", "Card: Sneaking"],
  ["Skills", "Card: Steady hand"],
  ["Fight", "Card: Longbow"],
  ["Fight", "Card: Broadsword"],
  ["Fight", "Armor 1, Card: Leather vest"],
  ["Fight", "Helmet 2, Card: Open helm"],
] as const;

test.each(CARDS)("in %s the card of %p takes only the content's place, and Back and Escape hand the focus to its button", async (tabName, button) => {
  await openSheet([asta]);
  await click(tab(tabName));
  await press(named(button));
  const title = card()?.querySelector("h3")?.textContent ?? "no card";
  expect([button.endsWith(`Card: ${title}`), headings(), chosenTab(), chosenMode()]).toEqual([true, [], tabName, "No boon or bane"]);
  await press(back());
  const afterBack = [card() === undefined, focusedName()];
  await press(named(button));
  const staysOpen = await pressEscape();
  expect([afterBack, [card() === undefined, focusedName()], staysOpen]).toEqual([[true, button], [true, button], true]);
});

test.each(CARDS)("in %s a click on either tab closes the card of %p, and the focus stays on the tab", async (tabName, button) => {
  await openSheet([asta]);
  for (const next of ["Skills", "Fight"]) {
    await click(tab(tabName));
    await press(named(button));
    // No focus first: Safari gives a clicked button none.
    await click(tab(next));
    expect([card() === undefined, chosenTab(), focusedName(), headings()[0]]).toEqual([true, next, next, next]);
  }
});

test("a weapon gone while its card is open hands the focus to the tab's heading", async () => {
  await openSheet([asta]);
  await click(tab("Fight"));
  await press(named("Card: Longbow"));
  await act(async () => sdk.push({ type: "character", character: { ...asta, weapons: [] }, active: true }));
  expect([card() === undefined, document.activeElement?.tagName, focusedName()]).toEqual([true, "H2", "Fight"]);
});

test.each([
  ["to the right", "Notes", 230, 330, 40 + 30],
  ["to the left", "Skills", -25, 60, 40 - 25],
])("a tab chosen while it is cut off %s scrolls its list to itself, and nothing else", async (_side, name, left, right, scrolled) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  undo.push(() => act(() => root.unmount()));
  const options = ["Skills", "Fight", "Notes"].map((label) => ({ value: label, label }));
  act(() => root.render(<TabList tabs={options} value="Fight" onChange={() => {}} label="Parts" panelId="panel" />));
  const list = container.querySelector<HTMLElement>('[role="tablist"]')!;
  const target = Array.from(list.children).find((child) => child.textContent === name) as HTMLElement;
  list.getBoundingClientRect = () => new DOMRect(0, 0, 300, 36);
  target.getBoundingClientRect = () => new DOMRect(left, 0, right - left, 30);
  list.scrollLeft = 40;
  const asked: unknown[] = [];
  target.focus = (options) => void asked.push(options);
  await click(target);
  expect([list.scrollLeft, asked]).toEqual([scrolled, [{ preventScroll: true }]]);
});

/** Lays the head's end at 400 px and the top of what is below it at `top`. */
function layBelowAt(top: number) {
  const original = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.parentElement !== sheet()) return original.call(this);
    return this.querySelector('[role="tabpanel"]') ? new DOMRect(0, top, 480, 900) : new DOMRect(0, 0, 480, 400);
  };
  undo.push(() => (HTMLElement.prototype.getBoundingClientRect = original));
}

test.each([
  ["whose top is 300.5 px under the head goes back by that, never past it", 107.5, 200],
  ["whose top shows stays where it is", 450, 500],
  ["whose top is right below the head stays where it is", 408, 500],
])("on a change of tab a sheet %s", async (_case, top, scrolled) => {
  await openSheet([asta]);
  sheet()!.scrollTop = 500;
  layBelowAt(top);
  await click(tab("Fight"));
  expect(sheet()!.scrollTop).toBe(scrolled);
});

test("what is below the head fills the sheet at least and never shrinks, so a short tab does not pull the head down", async () => {
  await openSheet([asta]);
  const below = panel()!.parentElement!;
  expect([below.parentElement === sheet(), below.style.flexShrink, below.style.minHeight]).toEqual([true, "0", "calc(100% + 16px - var(--voice-head, 0px))"]);
});
