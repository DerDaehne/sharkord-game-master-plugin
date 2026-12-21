import "./test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { CharacterView } from "../contract";
import { HELP_LINES } from "../help-text";
import { TEXT_LIMITS } from "../text-limits.fixture";
import { sampleCharacter } from "./sample-character";
import { installSdkMock, installUiMock, sdk } from "./sdk-mock";

// The page runs on the real store with a stand-in SDK and plain-element ui components.
installSdkMock();
installUiMock();

const { createRoot } = await import("react-dom/client");
const { DragonbanePage } = await import("./dragonbane-page");

const asta = sampleCharacter({ active: true });
const brann = sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000002", name: "Brann", active: false });
const kira = sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000003", name: "Kira", active: false });

let root: Root | undefined;
let container: HTMLElement;

beforeEach(() => {
  sdk.calls = [];
  sdk.payloads = [];
  sdk.answers = {};
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

async function mount(characters: CharacterView[]) {
  root = createRoot(container);
  act(() => root!.render(<DragonbanePage />));
  await act(async () => sdk.resolveList(characters));
}
const reject = (action: string, message: string) => (sdk.answers[action] = () => Promise.reject(new Error(message)));

const button = (text: string) => Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent === text);
const field = (text: string) => {
  const label = Array.from(container.querySelectorAll("label")).find((candidate) => candidate.textContent === text);
  return document.getElementById(label!.htmlFor) as HTMLInputElement;
};
const statuses = () => Array.from(container.querySelectorAll<HTMLElement>('[role="status"]'));
const status = (text: string) => statuses().find((element) => element.textContent === text);
const alertText = () => container.querySelector('[role="alert"]')?.textContent;
/** The page's text without the language choice, which tops every state of the page for now. */
function textBesideLanguageChoice() {
  const page = container.firstElementChild!.cloneNode(true) as HTMLElement;
  page.firstElementChild!.remove();
  return page.textContent;
}
const hasBar = () => container.textContent!.includes("You have unsaved changes");
// a boolean: a failed match on an element prints the whole document
const hasFocus = (element: Element | undefined) => element !== undefined && document.activeElement === element;
const click = (target: HTMLElement | undefined) => act(async () => target!.click());
/** clicks as a user does: the target takes the focus first */
const press = (target: HTMLElement | undefined) => {
  target!.focus();
  return click(target);
};
const answerSaves = (view: CharacterView) => (sdk.answers["char.update"] = async () => view);
const editSheet = () => press(button("Edit sheet"));
/** The texts of the sheet's status and the page's status line, in that order. */
const statusTexts = () => statuses().map((element) => element.textContent);
/** The fields of the read view, which has none, and of the form. */
const fieldCount = () => container.querySelectorAll("section input, section select, section textarea").length;
const meterNow = (label: string) => container.querySelector(`[role="meter"][aria-label="${label}"]`)?.getAttribute("aria-valuenow");
/** an action that stays pending until the returned function settles it */
function holdAnswer(action: string, value: unknown) {
  let finish = () => {};
  sdk.answers[action] = () => new Promise((resolve) => (finish = () => resolve(value)));
  return () => act(async () => finish());
}
const moreActions = (name: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="More actions for ${name}"]`) ?? undefined;
const listEntry = (name: string) => container.querySelector<HTMLButtonElement>(`nav button[title="${name}"]`) ?? undefined;
const heading = () => container.querySelector("h2")?.textContent;
const openDeleteConfirmation = () =>
  click(Array.from(container.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) => item.textContent === "Delete character"));
async function deleteShown() {
  await openDeleteConfirmation();
  await press(container.querySelector<HTMLButtonElement>("button[data-confirm]")!);
}

function typeInto(input: HTMLInputElement, value: string) {
  // React tracks the value it set; the prototype's setter bypasses that, as typing does.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
}

test("a character deleted elsewhere is reported instead of silently showing another one", async () => {
  await mount([asta, brann]);
  expect(container.querySelector("h2")?.textContent).toBe("Asta");
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  expect(statuses().map((element) => element.textContent)).toEqual(["Character deleted. It no longer exists; pick another one from the list."]);
  expect(container.querySelector("h2") === null).toBe(true);
});

test("the last character deleted elsewhere is reported without asking to pick another one", async () => {
  await mount([asta]);
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  expect(statuses().map((element) => element.textContent)).toEqual(["Character deleted. It no longer exists."]);
});

test("without a choice the active character is shown, also when it is not the first", async () => {
  await mount([brann, asta]);
  expect(heading()).toBe("Asta");
});

test("selecting another character drops the unsaved changes of the one before and shows its read view", async () => {
  await mount([asta, { ...brann, hp: { current: 6, max: 12 } }]);
  await editSheet();
  typeInto(field("HP current"), "4");
  expect(hasBar()).toBe(true);
  await click(listEntry("Brann"));
  expect(heading()).toBe("Brann");
  expect([hasBar(), fieldCount(), meterNow("Hit points"), button("Edit sheet") !== undefined]).toEqual([false, 0, "6", true]);
  await editSheet();
  expect(field("HP current").value).toBe("6");
});

test("a notice about one character is gone once another one is selected", async () => {
  await mount([asta, brann]);
  await click(listEntry("Brann"));
  await press(button("Set as active"));
  expect(status("Brann is now your active character.")).toBeDefined();
  await click(listEntry("Asta"));
  expect(heading()).toBe("Asta");
  expect(statuses().some((element) => element.textContent!.includes("Brann"))).toBe(false);
});

test("a failed load shows only its error line, in the error colour", async () => {
  root = createRoot(container);
  act(() => root!.render(<DragonbanePage />));
  await act(async () => sdk.rejectList(new Error("The server did not answer.")));
  expect(textBesideLanguageChoice()).toBe("Could not load your characters: The server did not answer.");
  expect(container.querySelector("span")?.style.color).toBe("var(--destructive)");
  expect(container.querySelectorAll("input, button").length).toBe(0);
});

test("the bar with Discard and Save shows only while there are unsaved changes, and Discard returns to the read view with the focus on Edit sheet", async () => {
  answerSaves(asta);
  await mount([asta]);
  await editSheet();
  expect(hasBar()).toBe(false);
  expect(button("Save") === undefined).toBe(true);

  typeInto(field("HP current"), "4");
  expect(hasBar()).toBe(true);
  await press(button("Discard"));
  expect([hasBar(), fieldCount(), meterNow("Hit points")]).toEqual([false, 0, "9"]);
  expect(hasFocus(button("Edit sheet"))).toBe(true);
  expect(statusTexts()).toEqual(["Changes discarded", ""]);

  await editSheet();
  expect(field("HP current").value).toBe("9");
  typeInto(field("HP current"), "4");
  await click(button("Save"));
  expect(hasBar()).toBe(false);
});

test("Edit sheet opens the form with the focus in the name field, and Done stands in its place until something changes", async () => {
  await mount([asta]);
  expect([fieldCount(), button("Done") === undefined]).toEqual([0, true]);
  await editSheet();
  expect([fieldCount() > 20, hasFocus(field("Name")), button("Edit sheet") === undefined, button("Done") !== undefined]).toEqual([true, true, true, true]);
  typeInto(field("HP current"), "4");
  expect([button("Done") === undefined, hasBar()]).toEqual([true, true]);
});

test("Done returns to the read view without saving, with the focus on Edit sheet and an empty status", async () => {
  await mount([asta]);
  await editSheet();
  await press(button("Done"));
  expect([fieldCount(), hasFocus(button("Edit sheet")), sdk.calls.includes("char.update")]).toEqual([0, true, false]);
  expect(statusTexts()).toEqual(["", ""]);
});

test("the sheet's status stays the same element from Edit sheet through Save, so a screen reader hears what arrives", async () => {
  answerSaves(asta);
  await mount([asta]);
  const before = statuses()[0];
  await editSheet();
  typeInto(field("HP current"), "4");
  const whileEditing = statuses()[0];
  await press(button("Save"));
  expect([before === whileEditing, whileEditing === statuses()[0], statuses()[0]!.textContent]).toEqual([true, true, "Saved"]);
});

test("in the read view a pushed change shows at once", async () => {
  await mount([asta]);
  act(() => sdk.push({ type: "character", character: { ...asta, hp: { current: 3, max: 14 }, notes: "Lost the map." }, active: true }));
  expect([meterNow("Hit points"), container.textContent!.includes("Lost the map."), fieldCount()]).toEqual(["3", true, 0]);
});

test("while editing, a pushed change of another field shows in the form and the own draft stays", async () => {
  answerSaves(asta);
  await mount([asta]);
  await editSheet();
  typeInto(field("Name"), "Astrid");
  act(() => sdk.push({ type: "character", character: { ...asta, notes: "Lost the map." }, active: true }));
  const notes = container.querySelector("textarea")!;
  expect([notes.value, field("Name").value, hasBar()]).toEqual(["Lost the map.", "Astrid", true]);
  await click(button("Save"));
  expect(sdk.payloads[sdk.calls.indexOf("char.update")]).toEqual({ characterId: asta.id, patch: { name: "Astrid" } });
});

test("a rejected save stays in the form, focuses its field, scrolled into view, and says Not saved at the bar", async () => {
  reject("char.update", "hp.max: Must be a whole number from 1 to 30.");
  await mount([asta]);
  await editSheet();
  const scrolled: Element[] = [];
  const realScroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolled.push(this);
  };
  try {
    typeInto(field("HP max"), "99");
    await press(button("Save"));
  } finally {
    HTMLElement.prototype.scrollIntoView = realScroll;
  }
  const max = field("HP max");
  expect(max.getAttribute("aria-invalid")).toBe("true");
  expect(document.getElementById(max.getAttribute("aria-describedby")!)?.textContent).toBe("Must be a whole number from 1 to 30.");
  expect(hasFocus(max)).toBe(true);
  expect(scrolled.length).toBe(1);
  expect(scrolled[0] === max).toBe(true);
  expect(alertText()).toBe("Not saved: Must be a whole number from 1 to 30.");
  expect([button("Edit sheet") === undefined, hasBar(), statusTexts()]).toEqual([true, true, ["", ""]]);
});

test("a rejection of a skill that is not saved yet lands at that skill's field", async () => {
  reject("char.update", "skills[1].name: Must be 1 to 40 characters long.");
  await mount([asta]);
  await editSheet();
  await click(button("Add skill"));
  await press(button("Save"));
  const names = Array.from(container.querySelectorAll("label"))
    .filter((label) => label.textContent === "Skill")
    .map((label) => document.getElementById(label.htmlFor)!);
  expect(names.length).toBe(2);
  expect(names[1]!.getAttribute("aria-invalid")).toBe("true");
  expect(hasFocus(names[1])).toBe(true);
});

const fieldsLabelled = (text: string) =>
  Array.from(container.querySelectorAll("label"))
    .filter((label) => label.textContent === text)
    .map((label) => document.getElementById(label.htmlFor) as HTMLInputElement);

test("Add ability, a name and Save send the whole ability list with the new heroic entry at the end", async () => {
  answerSaves(asta);
  await mount([asta]);
  await editSheet();
  await click(button("Add ability"));
  typeInto(fieldsLabelled("Ability")[2]!, "Fast learner");
  await click(button("Save"));
  expect(sdk.payloads[sdk.calls.indexOf("char.update")]).toEqual({
    characterId: asta.id,
    patch: { abilities: [...asta.abilities, { name: "Fast learner", kind: "heroic", wpCost: "" }] },
  });
});

test("a rejection of an ability that is not saved yet lands at that ability's field", async () => {
  reject("char.update", "abilities[2].name: Must be 1 to 40 characters long.");
  await mount([asta]);
  await editSheet();
  await click(button("Add ability"));
  await press(button("Save"));
  const names = fieldsLabelled("Ability");
  expect(names.map((name) => name.getAttribute("aria-invalid"))).toEqual([null, null, "true"]);
  expect(document.getElementById(names[2]!.getAttribute("aria-describedby")!)?.textContent).toBe("Must be 1 to 40 characters long.");
  expect(hasFocus(names[2])).toBe(true);
});

test("a rejected save that names no field says so at the bar", async () => {
  reject("char.update", "No such character. Reload the list.");
  await mount([asta]);
  await editSheet();
  typeInto(field("HP max"), "12");
  await click(button("Save"));
  expect(alertText()).toBe("Not saved: No such character. Reload the list.");
});

test("while saving, Save keeps the focus, says Saving and sends no second save", async () => {
  let finish = () => {};
  sdk.answers["char.update"] = () => new Promise((resolve) => (finish = () => resolve(asta)));
  await mount([asta]);
  await editSheet();
  typeInto(field("HP current"), "4");
  const save = button("Save")!;
  await press(save);
  expect(save.textContent).toBe("Saving…");
  expect(save.getAttribute("aria-disabled")).toBe("true");
  expect(hasFocus(save)).toBe(true);
  await click(save);
  expect(sdk.calls.filter((call) => call === "char.update")).toHaveLength(1);
  await act(async () => finish());
});

test("after Save the read view returns with the focus on Edit sheet, and a status says Saved until the next Edit sheet", async () => {
  answerSaves({ ...asta, hp: { current: 4, max: 14 } });
  await mount([asta]);
  await editSheet();
  typeInto(field("HP current"), "4");
  await press(button("Save"));
  expect([fieldCount(), meterNow("Hit points"), hasFocus(button("Edit sheet")), hasFocus(status("Saved"))]).toEqual([0, "4", true, false]);
  expect(statusTexts()).toEqual(["Saved", ""]);
  await editSheet();
  expect(statusTexts()).toEqual(["", ""]);
});

test("a second save after further changes is announced again and hands the focus back again", async () => {
  answerSaves(asta);
  await mount([asta]);
  await editSheet();
  typeInto(field("HP current"), "4");
  await press(button("Save"));
  expect(hasFocus(button("Edit sheet"))).toBe(true);
  await editSheet();
  typeInto(field("HP current"), "5");
  await press(button("Save"));
  expect([hasFocus(button("Edit sheet")), statusTexts()[0]]).toEqual([true, "Saved"]);
});

test("once a rejected value is corrected and saved, the form opens again without an error", async () => {
  reject("char.update", "hp.max: Must be a whole number from 1 to 30.");
  await mount([asta]);
  await editSheet();
  typeInto(field("HP max"), "99");
  await press(button("Save"));
  expect(field("HP max").getAttribute("aria-invalid")).toBe("true");
  answerSaves(asta);
  typeInto(field("HP max"), "12");
  await press(button("Save"));
  expect([fieldCount(), alertText()]).toEqual([0, undefined]);
  await editSheet();
  expect(field("HP max").getAttribute("aria-invalid")).toBeNull();
});

test("creating a character from the list announces it and opens its sheet", async () => {
  sdk.answers["char.create"] = async () => kira;
  await mount([asta]);
  typeInto(field("New character's name"), "Kira");
  await click(button("Create character"));
  expect(status("Kira created.")).toBeDefined();
  expect(container.querySelector("h2")?.textContent).toBe("Kira");
});

test("while creating, Create says it is busy and sends no second create, and the name field empties after", async () => {
  const finish = holdAnswer("char.create", kira);
  await mount([asta]);
  typeInto(field("New character's name"), "Kira");
  const create = button("Create character")!;
  await press(create);
  expect(create.getAttribute("aria-disabled")).toBe("true");
  await click(create);
  expect(sdk.calls.filter((call) => call === "char.create")).toHaveLength(1);
  await finish();
  expect(field("New character's name").value).toBe("");
});

test("a rejected create is announced at the name field, or under the form when it names no field", async () => {
  reject("char.create", "name: Must not be blank.");
  await mount([asta]);
  typeInto(field("New character's name"), "   ");
  await click(button("Create character"));
  const name = field("New character's name");
  expect(name.getAttribute("aria-invalid")).toBe("true");
  const error = document.getElementById(name.getAttribute("aria-describedby")!);
  expect(error?.textContent).toBe("Must not be blank.");
  expect(error?.getAttribute("role")).toBe("alert");

  reject("char.create", "You already have 10 characters. Delete one first.");
  await click(button("Create character"));
  expect(name.getAttribute("aria-invalid")).toBeNull();
  const formAlerts = Array.from(container.querySelectorAll('form [role="alert"]')).map((element) => element.textContent);
  expect(formAlerts).toEqual(["You already have 10 characters. Delete one first."]);
});

test("after setting a character active the focus is on its heading, its badge says Active and a status says so", async () => {
  await mount([brann]);
  await press(button("Set as active"));
  expect(sdk.calls).toContain("char.setActive");
  const heading = container.querySelector("h2")!;
  expect(hasFocus(heading)).toBe(true);
  expect(heading.parentElement!.querySelector("[data-badge]")?.textContent).toBe("Active");
  expect(status("Brann is now your active character.")).toBeDefined();
});

test("while setting a character active, Set as active says it is busy and sends no second call", async () => {
  const finish = holdAnswer("char.setActive", undefined);
  await mount([brann]);
  const activate = button("Set as active")!;
  await press(activate);
  expect(activate.getAttribute("aria-disabled")).toBe("true");
  await click(activate);
  expect(sdk.calls.filter((call) => call === "char.setActive")).toHaveLength(1);
  await finish();
});

test("a rejected Set as active keeps the sheet and says why as an alert", async () => {
  reject("char.setActive", "No such character. Reload the list.");
  await mount([brann]);
  await press(button("Set as active"));
  expect(alertText()).toBe("No such character. Reload the list.");
  expect(heading()).toBe("Brann");
});

test("after deleting a character a status says so and holds the focus", async () => {
  await mount([asta, brann]);
  await deleteShown();
  expect(sdk.calls).toContain("char.delete");
  expect(hasFocus(status("Asta deleted."))).toBe(true);
});

test("dismissing the delete confirmation hands the focus back to the More actions button", async () => {
  await mount([asta]);
  const more = moreActions("Asta");
  expect(more !== undefined).toBe(true);
  await press(more);
  await openDeleteConfirmation();
  await press(button("Cancel"));
  expect(container.querySelector("button[data-confirm]") === null).toBe(true);
  expect(sdk.calls.includes("char.delete")).toBe(false);
  expect(hasFocus(more)).toBe(true);
});

test("a rejected delete keeps the sheet, says why as an alert and hands the focus back to the More actions button", async () => {
  reject("char.delete", "No such character. Reload the list.");
  await mount([asta]);
  await deleteShown();
  expect(alertText()).toBe("No such character. Reload the list.");
  expect(heading()).toBe("Asta");
  expect(hasFocus(moreActions("Asta"))).toBe(true);
});

test("Delete is only in the menu, and its confirmation is destructive", async () => {
  await mount([asta]);
  const item = Array.from(container.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((entry) => entry.textContent === "Delete character")!;
  expect(item.dataset.variant).toBe("destructive");
  expect(Array.from(container.querySelectorAll("button")).filter((candidate) => candidate.textContent === "Delete").length).toBe(0);
  await click(item);
  const confirm = container.querySelector<HTMLButtonElement>("button[data-confirm]")!;
  expect(confirm.textContent).toBe("Delete");
  expect(confirm.className.split(" ")).toContain("bg-destructive");
});

function unmountPage() {
  act(() => root!.unmount());
  root = undefined;
}

test("Create character is the primary action only while there is no character", async () => {
  await mount([]);
  expect(button("Create character")!.dataset.variant).toBe("default");
  // the store loads afresh once the last component is gone
  unmountPage();
  await mount([asta]);
  expect(button("Create character")!.dataset.variant).toBe("outline");
});

test("without a character the page explains itself, asks for a name and repeats no page title", async () => {
  await mount([]);
  const panel = container.querySelector("section")!;
  expect(panel.textContent).toContain("This page keeps your Dragonbane character sheets.");
  expect(panel.contains(field("New character's name"))).toBe(true);
  expect(panel.contains(button("Create character")!)).toBe(true);
  const headings = Array.from(container.querySelectorAll("h1, h2, h3")).map((heading) => heading.textContent);
  expect(headings).toEqual(["Your first character", "Getting started"]);
});

const helpSection = () => Array.from(container.querySelectorAll("section")).find((section) => section.querySelector("h2")?.textContent === "Help");
const paragraphsOf = (section: Element | undefined) => Array.from(section?.querySelectorAll("p") ?? []).map((paragraph) => paragraph.textContent);

test("without a character the introduction is open under its own heading, one paragraph per help line, and no Help button", async () => {
  await mount([]);
  const intro = Array.from(container.querySelectorAll("section")).find((section) => section.querySelector("h2")?.textContent === "Getting started");
  expect(paragraphsOf(intro)).toEqual(HELP_LINES.en);
  expect(button("Help") === undefined).toBe(true);
});

test("with characters Help opens and closes the introduction, and says so with aria-expanded", async () => {
  await mount([asta]);
  const toggle = button("Help")!;
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(helpSection() === undefined).toBe(true);

  await click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(paragraphsOf(helpSection())).toEqual(HELP_LINES.en);
  expect(toggle.getAttribute("aria-controls") === helpSection()!.id).toBe(true);
  expect(helpSection()!.getAttribute("aria-labelledby") === helpSection()!.querySelector("h2")!.id).toBe(true);

  await click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(helpSection() === undefined).toBe(true);
});

test("Help is a native button the keyboard reaches, and keeps the focus while it toggles", async () => {
  await mount([asta]);
  const toggle = button("Help")!;
  expect(toggle.tagName === "BUTTON" && !toggle.disabled && toggle.tabIndex >= 0).toBe(true);
  await press(toggle);
  expect(hasFocus(toggle)).toBe(true);
});

test("creating the first character moves the focus to its announcement, not to the page body", async () => {
  sdk.answers["char.create"] = async () => kira;
  await mount([]);
  typeInto(field("New character's name"), "Kira");
  await press(button("Create character"));
  expect(hasFocus(status("Kira created."))).toBe(true);
});

test("the sheet explains what active means, and deleting the active character says none is active", async () => {
  await mount([asta, brann]);
  expect(container.textContent).toContain("Your active character's name is used in combat.");
  expect(container.textContent).not.toContain("No active character");
  await deleteShown();
  expect(container.textContent).toContain("No active character");
});

test("the hint that none is active shows exactly while characters exist and none of them is active", async () => {
  await mount([brann, kira]);
  expect(container.textContent).toContain("No active character. Open one and choose Set as active.");
  unmountPage();
  await mount([asta]);
  expect(container.textContent).not.toContain("No active character");
});

test("the hint that none is active is absent when only a later character is active", async () => {
  await mount([brann, asta]);
  expect(container.textContent).not.toContain("No active character");
});

test("a long name in the list keeps its whole text as a tooltip and its badge", async () => {
  const name = "Kira Ashwind of the Northern Reaches beyond the Grey Mountains".slice(0, 60);
  await mount([{ ...asta, name }]);
  const entry = container.querySelector("nav button")!;
  expect(entry.getAttribute("title")).toBe(name);
  expect(entry.querySelector("[data-badge]")?.textContent).toBe("Active");
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : [join(dir, entry.name)]));
}

// The host's Tailwind generates only the classes that occur in its ui sources.
test("every class on the page occurs in the host's ui sources", async () => {
  const uiDir = join(import.meta.dir, "../../.repos/sharkord/packages/ui/src");
  if (!existsSync(uiDir)) throw new Error(`HOST_SOURCES_MISSING: ${uiDir} does not exist; run \`bun run setup\` to check out the pinned host sources`);
  const hostTokens = new Set(sourceFiles(uiDir).flatMap((path) => readFileSync(path, "utf8").split(/[\s'"`{}()]+/)));
  const seen = new Set<string>();
  const collect = () => container.querySelectorAll("[class]").forEach((element) => element.classList.forEach((token) => seen.add(token)));

  await mount([]);
  collect();
  unmountPage();
  reject("char.update", "No such character. Reload the list.");
  await mount([asta]);
  await click(button("Help"));
  collect();
  await editSheet();
  typeInto(field("HP max"), "12");
  await click(button("Save"));
  await click(Array.from(container.querySelectorAll<HTMLElement>('[role="menuitem"]'))[0]);
  collect();
  answerSaves(asta);
  await click(button("Save"));
  expect(status("Saved")).toBeDefined();
  collect();

  // the bar, its error, the first-character panel, the read view's tiles and the destructive confirmation
  for (const token of ["shadow-lg", "text-destructive", "rounded-xl", "rounded-md", "bg-destructive"]) expect(seen).toContain(token);
  expect([...seen].filter((token) => !hostTokens.has(token))).toEqual([]);
});

test("Done stands first in the controls, where Edit sheet stood, and the row keeps the button's height once a change takes Done away", async () => {
  await mount([asta]);
  const row = () => statuses()[0]!.parentElement as HTMLElement;
  expect([row().firstElementChild?.textContent, row().style.minHeight]).toEqual(["Edit sheet", "36px"]);
  await editSheet();
  expect([row().firstElementChild?.textContent, row().style.minHeight]).toEqual(["Done", "36px"]);
  typeInto(field("HP current"), "4");
  expect([row().children.length, row().style.minHeight]).toEqual([1, "36px"]);
});

test("the new character's name field carries the greatest length the server takes for a name", async () => {
  await mount([asta]);
  const nameLimit = TEXT_LIMITS.find((limit) => limit.path === "name")!;
  expect(field("New character's name").getAttribute("maxlength")).toBe(String(nameLimit.max));
});
