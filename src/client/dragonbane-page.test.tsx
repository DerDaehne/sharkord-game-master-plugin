import "./test-dom";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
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
const { saveBarInset } = await import("./patch-editor");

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
const textsOf = (scope: ParentNode, selector: string) => Array.from(scope.querySelectorAll(selector), (element) => element.textContent);
const statuses = () => Array.from(container.querySelectorAll<HTMLElement>('[role="status"]'));
const status = (text: string) => statuses().find((element) => element.textContent === text);
const alertText = () => container.querySelector('[role="alert"]')?.textContent;
/** The text and the number of controls of a page without a header, its first row with the language switch left out. */
function besideLanguageRow() {
  const page = container.firstElementChild!.cloneNode(true) as HTMLElement;
  page.firstElementChild!.remove();
  return { text: page.textContent, controls: page.querySelectorAll("input, button").length };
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
const characterChoice = () => {
  const label = Array.from(container.querySelectorAll("label")).find((candidate) => candidate.textContent === "Character");
  return label ? (document.getElementById(label.htmlFor) as HTMLSelectElement) : undefined;
};
/** Picks the character by name in the header's select, as a user does: the select takes the focus first. */
async function choose(name: string) {
  const select = characterChoice()!;
  select.focus();
  select.value = Array.from(select.options).find((option) => option.textContent!.startsWith(name))!.value;
  await act(async () => select.dispatchEvent(new Event("change", { bubbles: true })));
}
const openNewCharacter = () => press(button("New character"));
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
  expect(statuses().map((element) => element.textContent)).toEqual(["Character deleted. It no longer exists; choose another one or create a new one."]);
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
  await choose("Brann");
  expect(heading()).toBe("Brann");
  expect([hasBar(), fieldCount(), meterNow("Hit points"), button("Edit sheet") !== undefined]).toEqual([false, 0, "6", true]);
  await editSheet();
  expect(field("HP current").value).toBe("6");
});

test("a notice about one character is gone once another one is selected", async () => {
  await mount([asta, brann]);
  await choose("Brann");
  await press(button("Set as active"));
  expect(status("Brann is now your active character.")).toBeDefined();
  await choose("Asta");
  expect(heading()).toBe("Asta");
  expect(statuses().some((element) => element.textContent!.includes("Brann"))).toBe(false);
});

test("a failed load shows only its error line, in the error colour", async () => {
  root = createRoot(container);
  act(() => root!.render(<DragonbanePage />));
  await act(async () => sdk.rejectList(new Error("The server did not answer.")));
  expect(besideLanguageRow()).toEqual({ text: "Could not load your characters: The server did not answer.", controls: 0 });
  expect(container.querySelector("span")?.style.color).toBe("var(--destructive)");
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

test("the death roll fields come with 0 HP in the draft and go with HP above 0, and Save sends HP and the changed count", async () => {
  answerSaves({ ...asta, hp: { current: 0, max: 14 }, deathRolls: { successes: 0, failures: 2 } });
  const hasFields = () => textsOf(container, "label").filter((label) => label!.startsWith("Death roll")).length;
  await mount([asta]);
  await editSheet();
  const shown = [hasFields()];
  typeInto(field("HP current"), "0");
  shown.push(hasFields());
  typeInto(field("HP current"), "3");
  shown.push(hasFields());
  typeInto(field("HP current"), "0");
  typeInto(field("Death roll failures"), "2");
  await press(button("Save"));

  expect(shown).toEqual([0, 2, 0]);
  expect(sdk.payloads[sdk.calls.indexOf("char.update")]).toEqual({ characterId: asta.id, patch: { hp: { current: 0 }, deathRolls: { failures: 2 } } });
  expect(container.querySelector('[role="meter"]')?.nextElementSibling?.textContent).toBe("Death rolls: 0/3 successes, 2/3 failures");
});

test("a rejected death roll count is marked at its field, which has the focus", async () => {
  reject("char.update", "deathRolls.successes: Must be a whole number from 0 to 3.");
  await mount([{ ...asta, hp: { current: 0, max: 14 } }]);
  await editSheet();
  typeInto(field("Death roll successes"), "9");
  await press(button("Save"));

  const successes = field("Death roll successes");
  expect([successes.getAttribute("aria-invalid"), hasFocus(successes)]).toEqual(["true", true]);
  expect(document.getElementById(successes.getAttribute("aria-describedby")!)?.textContent).toBe("Must be a whole number from 0 to 3.");
  expect(field("Death roll failures").hasAttribute("aria-invalid")).toBe(false);
});

test("a rejected death roll count keeps its field with HP above 0 in the same draft, marked and with the focus, until Discard", async () => {
  reject("char.update", "deathRolls.failures: Must be a whole number from 0 to 3.");
  await mount([{ ...asta, hp: { current: 0, max: 14 } }]);
  await editSheet();
  typeInto(field("Death roll failures"), "9");
  typeInto(field("HP current"), "3");
  await press(button("Save"));

  const failures = field("Death roll failures");
  expect([failures.value, failures.getAttribute("aria-invalid"), hasFocus(failures)]).toEqual(["9", "true", true]);
  await press(button("Discard"));
  await editSheet();
  typeInto(field("HP current"), "3");
  expect(textsOf(container, "label").filter((label) => label!.startsWith("Death roll"))).toEqual([]);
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

/** The patch of every char.update sent so far, oldest first. */
const sentPatches = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "char.update").map((payload) => (payload as { patch: unknown }).patch);
/** Opens the form, lets `change` edit it and clicks Save, whose answer stays out until the returned function gives it. */
async function saveAndHold(change: () => unknown, saved: CharacterView = asta) {
  const answer = holdAnswer("char.update", saved);
  await mount([asta]);
  await editSheet();
  await change();
  await press(button("Save"));
  return answer;
}
/** Saves what the form still holds; the server takes it. */
async function saveTheRest() {
  answerSaves(asta);
  await press(button("Save"));
}

test("a name typed while a save runs stays in the open form with the bar, and the next Save sends only the name", async () => {
  const answer = await saveAndHold(() => typeInto(field("HP current"), "4"), { ...asta, hp: { current: 4, max: 14 } });
  typeInto(field("Name"), "Asta the Bold");
  await answer();
  expect([fieldCount() > 0, field("Name").value, field("HP current").value, hasBar()]).toEqual([true, "Asta the Bold", "4", true]);
  expect([button("Save")!.textContent, button("Save")!.getAttribute("aria-disabled")]).toEqual(["Save", null]);
  await saveTheRest();
  expect(sentPatches()).toEqual([{ hp: { current: 4 } }, { name: "Asta the Bold" }]);
  expect([fieldCount(), statusTexts()]).toEqual([0, ["Saved", ""]]);
});

test("a field changed again while its save runs keeps the newer value, and the next Save sends it", async () => {
  const answer = await saveAndHold(() => typeInto(field("HP current"), "4"), { ...asta, hp: { current: 4, max: 14 } });
  typeInto(field("HP current"), "5");
  await answer();
  expect(field("HP current").value).toBe("5");
  await saveTheRest();
  expect(sentPatches()).toEqual([{ hp: { current: 4 } }, { hp: { current: 5 } }]);
});

test("HP max typed while HP current is saved is all the next Save sends", async () => {
  const answer = await saveAndHold(() => typeInto(field("HP current"), "4"), { ...asta, hp: { current: 4, max: 14 } });
  typeInto(field("HP max"), "15");
  await answer();
  expect([field("HP current").value, field("HP max").value]).toEqual(["4", "15"]);
  await saveTheRest();
  expect(sentPatches()).toEqual([{ hp: { current: 4 } }, { hp: { max: 15 } }]);
});

test("a weapon added while the ability list is saved is all the next Save sends", async () => {
  const answer = await saveAndHold(async () => {
    await click(button("Add ability"));
    typeInto(fieldsLabelled("Ability")[2]!, "Fast learner");
  });
  await click(button("Add weapon"));
  await answer();
  await saveTheRest();
  const patches = sentPatches() as Record<string, unknown[]>[];
  expect(patches.map((patch) => Object.keys(patch))).toEqual([["abilities"], ["weapons"]]);
  expect(patches[1]!.weapons).toHaveLength(asta.weapons.length + 1);
});

test("an ability list changed again while it is saved goes whole into the next Save", async () => {
  const fastLearner = { name: "Fast learner", kind: "heroic", wpCost: "" };
  const answer = await saveAndHold(async () => {
    await click(button("Add ability"));
    typeInto(fieldsLabelled("Ability")[2]!, "Fast learner");
  });
  typeInto(fieldsLabelled("Ability")[2]!, "Faster learner");
  await answer();
  await saveTheRest();
  expect(sentPatches()).toEqual([
    { abilities: [...asta.abilities, fastLearner] },
    { abilities: [...asta.abilities, { ...fastLearner, name: "Faster learner" }] },
  ]);
});

test("with input left after a save the status does not say Saved and the focus stays in the field typed into", async () => {
  const answer = await saveAndHold(() => typeInto(field("Name"), "Asta the Bold"), { ...asta, name: "Asta the Bold" });
  const max = field("HP max");
  max.focus();
  typeInto(max, "15");
  await answer();
  expect([hasFocus(field("HP max")), field("HP max").value]).toEqual([true, "15"]);
  expect(statusTexts()).toEqual(["", ""]);
});

test("a rejected save keeps what was sent and what was typed meanwhile, shows the error, and the next Save sends both", async () => {
  let refuse = () => {};
  sdk.answers["char.update"] = () => new Promise((_, rejectSave) => (refuse = () => rejectSave(new Error("The server is busy."))));
  await mount([asta]);
  await editSheet();
  typeInto(field("HP current"), "4");
  await press(button("Save"));
  typeInto(field("Name"), "Asta the Bold");
  await act(async () => refuse());
  expect([field("HP current").value, field("Name").value, hasBar()]).toEqual(["4", "Asta the Bold", true]);
  expect(alertText()).toBe("Not saved: The server is busy.");
  await saveTheRest();
  expect(sentPatches()).toEqual([{ hp: { current: 4 } }, { hp: { current: 4 }, name: "Asta the Bold" }]);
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

const hasField = (text: string) => Array.from(container.querySelectorAll("label")).some((label) => label.textContent === text);

test("New character opens a form with the focus in its name field, and creating announces the new one, shows it and closes the form", async () => {
  sdk.answers["char.create"] = async () => kira;
  await mount([asta]);
  const toggle = button("New character")!;
  const closed = [toggle.getAttribute("aria-expanded"), toggle.hasAttribute("aria-controls"), hasField("New character's name")];
  await openNewCharacter();
  const name = field("New character's name");
  const form = name.form!;
  expect([closed, toggle.getAttribute("aria-expanded"), toggle.getAttribute("aria-controls") === form.id && form.id !== "", hasFocus(name)]).toEqual([
    ["false", false, false],
    "true",
    true,
    true,
  ]);

  typeInto(name, "Kira");
  await press(button("Create character"));
  expect([heading(), container.querySelector("form") === null, button("New character")?.getAttribute("aria-expanded")]).toEqual(["Kira", true, "false"]);
  expect(hasFocus(status("Kira created."))).toBe(true);
});

test("Escape in the new character form or a second click on New character closes it, and the focus is on the button", async () => {
  await mount([asta]);
  const toggle = button("New character")!;
  await openNewCharacter();
  await act(async () => field("New character's name").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  const afterEscape = [hasField("New character's name"), toggle.getAttribute("aria-expanded"), toggle.hasAttribute("aria-controls"), hasFocus(toggle)];
  await openNewCharacter();
  await press(toggle);
  expect([afterEscape, hasField("New character's name"), toggle.getAttribute("aria-expanded"), hasFocus(toggle)]).toEqual([[false, "false", false, true], false, "false", true]);
});

test("while creating, Create says it is busy and sends no second create, and the form opens empty again", async () => {
  const finish = holdAnswer("char.create", kira);
  await mount([asta]);
  await openNewCharacter();
  typeInto(field("New character's name"), "Kira");
  const create = button("Create character")!;
  await press(create);
  expect(create.getAttribute("aria-disabled")).toBe("true");
  await click(create);
  expect(sdk.calls.filter((call) => call === "char.create")).toHaveLength(1);
  await finish();
  await openNewCharacter();
  expect(field("New character's name").value).toBe("");
});

test("a rejected create is announced at the name field, or under the form when it names no field", async () => {
  reject("char.create", "name: Must not be blank.");
  await mount([asta]);
  await openNewCharacter();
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

test("Deselect sends null, then the focus is on the heading, a status says so and Set as active is back", async () => {
  await mount([asta]);
  await press(button("Deselect"));
  expect([sdk.calls.at(-1), sdk.payloads.at(-1)]).toEqual(["char.setActive", { characterId: null }]);
  const name = container.querySelector("h2")!;
  expect([hasFocus(name), name.textContent, name.parentElement!.querySelector("[data-badge]") === null]).toEqual([true, "Asta", true]);
  expect(status("Asta is no longer your active character.")).toBeDefined();
  expect([button("Deselect") === undefined, button("Set as active") !== undefined]).toEqual([true, true]);
});

test("while deselecting, Deselect says it is busy and sends no second call", async () => {
  const finish = holdAnswer("char.setActive", undefined);
  await mount([asta]);
  const deselect = button("Deselect")!;
  await press(deselect);
  expect(deselect.getAttribute("aria-disabled")).toBe("true");
  await click(deselect);
  expect(sdk.calls.filter((call) => call === "char.setActive")).toHaveLength(1);
  await finish();
});

test("a rejected Deselect keeps the character active and says why as an alert", async () => {
  reject("char.setActive", "Your account was not found. Sign in again.");
  await mount([asta]);
  await press(button("Deselect"));
  expect([alertText(), button("Deselect") !== undefined]).toEqual(["Your account was not found. Sign in again.", true]);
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

test("a delete here whose push arrives before its answer never reads as one from elsewhere", async () => {
  const answer = holdAnswer("char.delete", {});
  await mount([asta, brann]);
  await deleteShown();
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  const beforeAnswer = [heading(), statusTexts(), hasFocus(statuses()[0])];
  await answer();

  expect([beforeAnswer, heading(), hasFocus(status("Asta deleted."))]).toEqual([[undefined, [""], false], "Brann", true]);
});

test("a delete here that fails because the character went elsewhere meanwhile says so and holds the focus", async () => {
  let refuse = () => {};
  sdk.answers["char.delete"] = () => new Promise((_, fail) => (refuse = () => fail(new Error("No such character. Reload the list."))));
  await mount([asta, brann]);
  await deleteShown();
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  await act(async () => refuse());

  expect([statusTexts(), hasFocus(statuses()[0])]).toEqual([["Character deleted. It no longer exists; choose another one or create a new one."], true]);
});

/** Holds every delete back; the returned function answers the one of that character. */
function holdDeletes() {
  const finish = new Map<string, () => void>();
  sdk.answers["char.delete"] = (payload) => new Promise((resolve) => finish.set((payload as { characterId: string }).characterId, () => resolve({})));
  return (character: CharacterView) => act(async () => finish.get(character.id)!());
}

test("while a delete here waits for its answer, another character's deletion elsewhere is reported and holds the focus", async () => {
  holdDeletes();
  await mount([asta, brann, kira]);
  await deleteShown();
  await choose("Brann");
  act(() => sdk.push({ type: "characterDeleted", characterId: brann.id }));

  expect([statusTexts(), hasFocus(statuses()[0])]).toEqual([["Character deleted. It no longer exists; choose another one or create a new one."], true]);
});

test("of two deletes here under way, the first one's answer does not make the second read as one from elsewhere", async () => {
  const answer = holdDeletes();
  await mount([asta, brann, kira]);
  await deleteShown();
  await choose("Brann");
  await deleteShown();
  await answer(asta);
  act(() => sdk.push({ type: "characterDeleted", characterId: brann.id }));
  const beforeSecond = statusTexts();
  await answer(brann);

  expect([beforeSecond, heading(), hasFocus(status("Brann deleted."))]).toEqual([["Asta deleted."], "Kira", true]);
});

test("a character chosen while a delete here waits for its answer stays shown", async () => {
  const answer = holdDeletes();
  await mount([asta, brann, kira]);
  await deleteShown();
  await choose("Kira");
  await answer(asta);

  expect([heading(), statusTexts()]).toEqual(["Kira", ["", "Asta deleted."]]);
});

test("deleting the only character drops the message about its creation before the answer", async () => {
  const answer = holdDeletes();
  sdk.answers["char.create"] = async () => kira;
  await mount([]);
  typeInto(field("New character's name"), "Kira");
  await press(button("Create character"));
  const created = statusTexts();
  await deleteShown();
  act(() => sdk.push({ type: "characterDeleted", characterId: kira.id }));
  const beforeAnswer = statusTexts();
  await answer(kira);

  expect([created, beforeAnswer, statusTexts(), hasFocus(statuses()[0])]).toEqual([["", "Kira created."], [], ["Kira deleted."], true]);
});

test("after a rejected delete, a deletion elsewhere is still reported", async () => {
  reject("char.delete", "The server did not answer.");
  await mount([asta, brann]);
  await deleteShown();
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));

  expect(statusTexts()).toEqual(["Character deleted. It no longer exists; choose another one or create a new one."]);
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
  await openNewCharacter();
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

const follows = (first: Node | undefined, second: Node | undefined) =>
  first !== undefined && second !== undefined && (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

test("the hint that none is active shows under the header, before the sheet, exactly while characters exist and none of them is active", async () => {
  await mount([brann, kira]);
  const hint = Array.from(container.querySelectorAll("p")).find((paragraph) => paragraph.textContent === "No active character. Open one and choose Set as active.");
  const header = headerParts().identity.parentElement!;
  const bar = container.querySelector('nav[aria-label="Sections"]') ?? undefined;
  expect([hint !== undefined, header.contains(hint ?? null), follows(header, hint), follows(hint, bar), hint?.style.color]).toEqual([true, false, true, true, "var(--muted-foreground)"]);
  unmountPage();
  await mount([asta]);
  expect(container.textContent).not.toContain("No active character");
});

test("the hint that none is active is absent when only a later character is active", async () => {
  await mount([brann, asta]);
  expect(container.textContent).not.toContain("No active character");
});

test("a long name stays whole and wraps in the header, and its option in the choice of character keeps it whole", async () => {
  const name = "Kira Ashwind of the Northern Reaches beyond the Grey Mountains".slice(0, 60);
  await mount([{ ...asta, name }, brann]);
  const title = container.querySelector("h2")!;
  expect([title.textContent, title.style.overflowWrap, characterChoice()?.options[0]?.textContent]).toEqual([name, "anywhere", `${name} · Active`]);
});

/** Each control's name in reading order: a select by its label, a button by its aria-label or text; the open menu's items left out. */
function controlNames(scope: Element) {
  return Array.from(scope.querySelectorAll<HTMLElement>("select, button:not([role=menuitem])"), (control) =>
    control instanceof HTMLSelectElement ? container.querySelector(`label[for="${control.id}"]`)?.textContent : (control.getAttribute("aria-label") ?? control.textContent),
  );
}
/** The header's left part with the name, and its right part with the actions. */
function headerParts() {
  const identity = container.querySelector("h2")!.parentElement!.parentElement!;
  return { identity, actions: identity.nextElementSibling! };
}

test("the header shows name, Active, kin, profession and age and what active means, and on the right its actions in reading order", async () => {
  await mount([asta, brann]);
  const name = container.querySelector("h2")!;
  const { identity, actions } = headerParts();
  expect([name.textContent, name.style.fontSize, name.style.fontWeight, name.getAttribute("tabindex"), name.parentElement!.querySelector("[data-badge]")?.textContent]).toEqual([
    "Asta",
    "24px",
    "600",
    "-1",
    "Active",
  ]);
  expect(textsOf(identity, "p")).toEqual(["Human · Hunter · adult", "Your active character's name is used in combat."]);
  expect(controlNames(identity)).toEqual(["Deselect"]);
  expect(controlNames(actions)).toEqual(["Character", "New character", "Edit sheet", "Help", "Deutsch", "English", "More actions for Asta"]);
  expect([controlNames(container.firstElementChild!).slice(0, 7), container.querySelectorAll("[tabindex]:not([tabindex='-1'], [role=radio])").length]).toEqual([
    ["Deselect", "Character", "New character", "Edit sheet", "Help", "Deutsch", "English"],
    0,
  ]);
});

test("a character not active has Set as active beside its name, and a header with only a profession reads just that", async () => {
  await mount([{ ...brann, kin: "", profession: "Hunter", age: " " }, kira]);
  const { identity, actions } = headerParts();
  expect([controlNames(identity), textsOf(identity, "p")]).toEqual([["Set as active"], ["Hunter", "Your active character's name is used in combat."]]);
  expect(controlNames(actions)).toEqual(["Character", "New character", "Edit sheet", "Help", "Deutsch", "English", "More actions for Brann"]);
  unmountPage();
  await mount([{ ...asta, kin: "", profession: "", age: "" }]);
  expect(textsOf(headerParts().identity, "p")).toEqual(["Your active character's name is used in combat."]);
});

test("with two characters or more a select in the header names them, the active one marked, and holds the shown one; with one there is none", async () => {
  await mount([{ ...asta, active: false }, { ...brann, active: true }]);
  const shownFirst = characterChoice()!.value;
  await choose("Asta");
  const select = characterChoice()!;
  expect([shownFirst, select.value, Array.from(select.options, (option) => [option.value, option.textContent])]).toEqual([
    brann.id,
    asta.id,
    [
      [asta.id, "Asta"],
      [brann.id, "Brann · Active"],
    ],
  ]);
  expect([container.querySelector("nav")?.getAttribute("aria-label"), Array.from(container.querySelectorAll<HTMLElement>("[style]")).filter((element) => element.style.flex.includes("240px")).length]).toEqual(["Sections", 0]);
  unmountPage();
  await mount([asta]);
  expect(characterChoice() === undefined).toBe(true);
});

test("a choice in the select shows that character without a call to the server, and the new header's select keeps the focus", async () => {
  await mount([asta, brann]);
  await choose("Brann");
  expect([heading(), sdk.calls, hasFocus(characterChoice()), characterChoice()?.value]).toEqual(["Brann", ["char.listMine"], true, brann.id]);
});

test("after the shown character is deleted elsewhere, the select stays on an empty entry and leads to the one that is left", async () => {
  await mount([asta, brann]);
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  const select = characterChoice()!;
  const left = [select.value, Array.from(select.options, (option) => [option.value, option.disabled])];
  await choose("Brann");
  expect([left, heading(), statusTexts()]).toEqual([
    [
      "",
      [
        ["", true],
        [brann.id, false],
      ],
    ],
    "Brann",
    ["", ""],
  ]);
});

test("the page's scroll container is positioned, so the sr-only texts in it scroll with it, reading and editing", async () => {
  await mount([asta]);
  const page = container.firstElementChild as HTMLElement;
  const reading = [page.style.position, page.style.overflowY, page.querySelectorAll("section .sr-only").length > 0];
  await editSheet();
  expect([reading, page.style.position]).toEqual([["relative", "auto", true], "relative"]);
});

test("the page keeps room for its scrollbar, so a card cannot switch between column and layer with it", async () => {
  await mount([asta]);
  expect((container.firstElementChild as HTMLElement).style.getPropertyValue("scrollbar-gutter")).toBe("stable");
});

test("the read view has the section bar in the page's own scroll container, the form has none, and the page's scroll padding follows the bar", async () => {
  const realResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    report: ResizeObserverCallback;
    constructor(report: ResizeObserverCallback) {
      this.report = report;
    }
    observe(target: Element) {
      this.report([{ target, contentRect: target.getBoundingClientRect() } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  const bar = () => container.querySelector('nav[aria-label="Sections"]') ?? undefined;
  try {
    await mount([asta]);
    const page = container.firstElementChild as HTMLElement;
    const reading = [bar()?.parentElement === page, page.style.overflowY, page.style.padding, page.style.scrollPaddingTop];
    await editSheet();
    const editing = [bar() === undefined, page.style.scrollPaddingTop];
    await press(button("Done"));
    // happy-dom lays nothing out, so the bar is 0 px tall and the padding is the 8 px below it
    expect([reading, editing, bar() !== undefined]).toEqual([[true, "auto", "0px 16px 16px", "8px"], [true, ""], true]);
  } finally {
    globalThis.ResizeObserver = realResizeObserver;
  }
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
  await openNewCharacter();
  const nameLimit = TEXT_LIMITS.find((limit) => limit.path === "name")!;
  expect(field("New character's name").getAttribute("maxlength")).toBe(String(nameLimit.max));
});

// The voice sheet's 480 px cover a 1280 px window from x 800 and a 1024 px one from x 544.
test("the save bar is inset by as much as the voice sheet covers of it, at 1280 and at 1024 px", () => {
  expect(saveBarInset(314, 1264, 1280)).toBe(464);
  expect(saveBarInset(314, 1008, 1024)).toBe(464);
});

test("a save bar left of the voice sheet is not inset, and one reaching 100 px under it is inset by 100", () => {
  expect(saveBarInset(314, 1400, 1920)).toBe(0);
  expect(saveBarInset(314, 1540, 1920)).toBe(100);
});

test("the save bar is not inset when less than 200 px of it would stay free, and is at exactly 200", () => {
  expect(saveBarInset(298, 760, 768)).toBe(0);
  expect(saveBarInset(601, 1264, 1280)).toBe(0);
  expect(saveBarInset(600, 1264, 1280)).toBe(464);
});

test("the choice's label is for screen readers only, New character is a small outline button and Help a ghost one", async () => {
  await mount([asta, brann]);
  const label = Array.from(container.querySelectorAll("label")).find((candidate) => candidate.textContent === "Character")!;
  const look = (text: string) => [button(text)?.dataset.variant, button(text)?.dataset.size];

  expect([label.className, look("New character"), look("Help")]).toEqual(["sr-only", ["outline", "sm"], ["ghost", "default"]]);
});

describe("after the shown character was deleted elsewhere", () => {
  async function mountAndDeleteAsta() {
    await mount([asta, brann]);
    act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  }

  test("the page offers the choice, New character, Help and the language switch in that order, and nothing that needs a character", async () => {
    await mountAndDeleteAsta();

    expect(controlNames(container.firstElementChild!)).toEqual(["Character", "New character", "Help", "Deutsch", "English"]);
    expect([characterChoice()?.value, button("New character")?.getAttribute("aria-expanded"), container.querySelector("h2") === null]).toEqual(["", "false", true]);
  });

  test("the message has the focus and stands before the choice, so Tab leads from it to the controls", async () => {
    await mount([asta, brann]);
    button("Edit sheet")!.focus();
    act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
    const message = statuses()[0]!;

    expect([hasFocus(message), (message.compareDocumentPosition(characterChoice()!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0]).toEqual([true, true]);
  });

  test("once the last one left is deleted elsewhere too, the focus is on the empty page's message", async () => {
    await mount([asta, brann]);
    button("Edit sheet")!.focus();
    act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
    act(() => sdk.push({ type: "characterDeleted", characterId: brann.id }));

    expect([statusTexts(), hasFocus(statuses()[0])]).toEqual([["Character deleted. It no longer exists."], true]);
  });

  test("the hint says that none is active", async () => {
    await mountAndDeleteAsta();

    expect(textsOf(container, "p")).toContain("No active character. Open one and choose Set as active.");
  });

  test("its New character and Help look as in the header", async () => {
    await mountAndDeleteAsta();
    const look = (text: string) => [button(text)?.dataset.variant, button(text)?.dataset.size];

    expect([look("New character"), look("Help")]).toEqual([["outline", "sm"], ["ghost", "default"]]);
  });

  test("New character opens the form with the focus in its name field, and creating shows the new character and announces it", async () => {
    sdk.answers["char.create"] = async () => kira;
    await mountAndDeleteAsta();
    const toggle = button("New character")!;
    await openNewCharacter();
    const name = field("New character's name");
    const opened = [toggle.getAttribute("aria-expanded"), toggle.getAttribute("aria-controls") === name.form!.id, hasFocus(name)];
    typeInto(name, "Kira");
    await press(button("Create character"));

    expect([opened, heading(), hasFocus(status("Kira created."))]).toEqual([["true", true, true], "Kira", true]);
  });

  test("Escape closes the new character form and hands the focus to New character", async () => {
    await mountAndDeleteAsta();
    await openNewCharacter();
    await act(async () => field("New character's name").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

    expect([hasField("New character's name"), button("New character")?.getAttribute("aria-expanded"), hasFocus(button("New character"))]).toEqual([false, "false", true]);
  });

  test("Help opens and closes the introduction", async () => {
    await mountAndDeleteAsta();
    const toggle = button("Help")!;
    await click(toggle);
    const opened = [toggle.getAttribute("aria-expanded"), paragraphsOf(helpSection()), toggle.getAttribute("aria-controls") === helpSection()?.id];
    await click(toggle);

    expect([opened, toggle.getAttribute("aria-expanded"), helpSection() === undefined]).toEqual([["true", HELP_LINES.en, true], "false", true]);
  });

  test("focus in the deleted character's sheet moves to the status line, and focus outside the page stays where it is", async () => {
    await mount([asta, brann]);
    button("Edit sheet")!.focus();
    const premise = hasFocus(button("Edit sheet"));
    act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
    const fromSheet = hasFocus(statuses()[0]);
    unmountPage();
    const outside = document.createElement("button");
    document.body.append(outside);
    await mount([asta, brann]);
    outside.focus();
    act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));

    expect([premise, fromSheet, hasFocus(outside)]).toEqual([true, true, true]);
  });

  test("every class there occurs in the host's ui sources", async () => {
    const uiDir = join(import.meta.dir, "../../.repos/sharkord/packages/ui/src");
    const hostTokens = new Set(sourceFiles(uiDir).flatMap((path) => readFileSync(path, "utf8").split(/[\s'"`{}()]+/)));
    await mountAndDeleteAsta();
    await openNewCharacter();
    await click(button("Help"));
    const seen = new Set<string>();
    container.querySelectorAll("[class]").forEach((element) => element.classList.forEach((token) => seen.add(token)));

    expect([seen.has("sr-only"), [...seen].filter((token) => !hostTokens.has(token))]).toEqual([true, []]);
  });
});
