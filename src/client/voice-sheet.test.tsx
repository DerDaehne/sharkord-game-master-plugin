import "./test-dom";
import { ChannelType, PluginSlot } from "@sharkord/plugin-sdk";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { CHECK_ROLL_COMPONENT, type CharacterPatch, type CharacterView } from "../contract";
import type { CheckOutcome, CheckResult } from "../dice/check";
import { withPatch } from "./character-list";
import { sampleCharacter } from "./sample-character";
import { installSdkMock, installUiMock, sdk, ui } from "./sdk-mock";

// The slot runs on the real store with a stand-in SDK and plain-element ui components.
installSdkMock();
installUiMock();

const { createRoot } = await import("react-dom/client");
const { VoiceSheet } = await import("./voice-sheet");
const { commitPool } = await import("./sheet/controls");
const { DragonbanePage } = await import("./dragonbane-page");
const { components, messageComponents } = await import("./index");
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

beforeEach(() => {
  sdk.ownUserId = 7;
  sdk.calls = [];
  sdk.payloads = [];
  sdk.answers = {};
  sdk.hotkeys = {};
  sdk.hotkeysEnabled = false;
  sdk.selectedChannelId = GENERAL.id;
  sdk.channels = [GENERAL, GENERAL_VOICE];
  ui.sheetModal = undefined;
  ui.sheetInteractOutside = undefined;
  ui.closeAutoFocus = undefined;
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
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
const updates = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "char.update");
// a boolean: a failed match on an element prints the whole document
const hasFocus = (element: Element | undefined) => element !== undefined && document.activeElement === element;
const click = (target: HTMLElement | undefined) => act(async () => target!.click());
const press = (target: HTMLElement | undefined) => {
  target!.focus();
  return click(target);
};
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

test("with an active character the sheet shows its name, the quick changes, then the whole sheet read-only", async () => {
  await mount([asta]);
  expect(title()).toBe("Asta");
  expect(headings()).toEqual([
    "Asta",
    "Quick changes",
    "Roll a skill",
    "Character",
    "Attributes and conditions",
    "Hit points and willpower",
    "Skills",
    "Abilities",
    "Equipment",
    "Notes",
  ]);
  expect([reading("HP"), reading("WP")]).toEqual(["HP 9 / 14", "WP 11 / 11"]);
  expect(sheetText()).toContain("Edit the whole sheet on the Dragonbane page.");
});

test("the read-only sheet shows each ability's name, kind and WP cost, locked, without Add or Remove", async () => {
  await mount([asta]);
  const section = Array.from(sheet()!.querySelectorAll("section")).find((candidate) => candidate.querySelector("h2")?.textContent === "Abilities")!;
  const fields = Array.from(section.querySelectorAll<HTMLInputElement & HTMLSelectElement>("input, select"));

  expect(fields.map((field) => [field.tagName === "SELECT" ? field.selectedOptions[0]?.textContent : field.value, field.readOnly || field.disabled])).toEqual([
    ["Night eyes", true],
    ["Innate", true],
    ["", true],
    ["Steady hand", true],
    ["Heroic", true],
    ["3", true],
  ]);
  expect(section.querySelectorAll("button").length).toBe(0);
});

test("only the choice, the quick changes, the rolls and the key picker can be used; the whole sheet below is locked", async () => {
  sdk.hotkeysEnabled = true;
  await mount([asta, brann]);
  const controls = Array.from(sheet()!.querySelectorAll<HTMLInputElement>("input, select, textarea, button"));
  const usable = controls.filter((control) => !control.disabled && !control.readOnly);
  const nameOf = (control: HTMLElement) =>
    control.getAttribute("aria-label") ?? sheet()!.querySelector(`label[for="${control.id}"]`)?.textContent ?? control.textContent;
  expect(usable.map(nameOf)).toEqual([
    "Active character",
    "HP −1",
    "HP +1",
    "WP −1",
    "WP +1",
    "Exhausted",
    "Sickly",
    "Dazed",
    "Angry",
    "Scared",
    "Disheartened",
    "No boon or bane",
    "Boon",
    "Bane",
    "Roll Sneaking (14)",
    "Not bound",
  ]);
  expect(controls.length).toBeGreaterThan(usable.length + 20);
  const buttons = Array.from(sheet()!.querySelectorAll("button")).map((button) => button.textContent!);
  expect(buttons.filter((text) => text.startsWith("Add") || text === "Remove")).toEqual([]);
  expect(sheetText()).not.toContain("You have unsaved changes");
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
  sdk.answers.roll = async () => ({ value: 14, rolls: [20], keptIndex: 0, outcome: "failure" });
  await mount([asta, brann]);
  // A failed roll adds the offer to push.
  await click(named("Roll Sneaking (14)"));
  expect(named("Push Sneaking") !== undefined).toBe(true);
  const classes = Array.from(container.querySelectorAll("[class]")).flatMap((element) => Array.from(element.classList));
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

test("a condition click sends the opposite of its saved value", async () => {
  answerUpdates(asta);
  await mount([asta]);
  await click(labelled("Dazed"));
  await click(labelled("Angry"));
  expect(updates()).toEqual([
    { characterId: asta.id, patch: { conditions: { dazed: false } } },
    { characterId: asta.id, patch: { conditions: { angry: true } } },
  ]);
  expect([labelled("Dazed")!.checked, labelled("Angry")!.checked]).toEqual([false, true]);
});

test.each([
  ["HP −1", { hp: { current: 0, max: 14 } }],
  ["WP +1", { wp: { current: 11, max: 11 } }],
] as const)("%s at its limit is marked disabled and sends nothing", async (name, pools) => {
  await mount([{ ...asta, ...pools }]);
  expect(named(name)!.getAttribute("aria-disabled")).toBe("true");
  await click(named(name));
  expect(updates()).toEqual([]);
});

test("a second click before the answer sends nothing, and the answer shows in the display", async () => {
  const finish = holdAnswer("char.update", { ...asta, hp: { current: 8, max: 14 } });
  await mount([asta]);
  await click(named("HP −1"));
  await click(named("HP −1"));
  await click(labelled("Sickly"));
  expect(updates().length).toBe(1);
  expect([named("HP −1")!.getAttribute("aria-disabled"), reading("HP")]).toEqual(["true", "HP 9 / 14"]);
  await finish();
  expect([named("HP −1")!.hasAttribute("aria-disabled"), reading("HP")]).toEqual([false, "HP 8 / 14"]);
});

test.each([
  ["hp.current: Must be from 0 to HP max (14).", "Not saved: Must be from 0 to HP max (14)."],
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

test("without characters the sheet points to the page and has no quick changes", async () => {
  await mount([]);
  expect(title()).toBe("Character sheet");
  expect(sheetText()).toContain("You have no character yet. Create one on the Dragonbane page.");
  expect(headings()).toEqual(["Character sheet"]);
});

test("one active character shows its name without a choice", async () => {
  await mount([asta]);
  expect([title(), labelled("Active character") === undefined]).toEqual(["Asta", true]);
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

test("characters without an active one show the choice with an empty entry and no quick changes", async () => {
  await mount([{ ...asta, active: false }, brann]);
  const select = labelled("Active character")!;
  expect([select.value, select.selectedOptions[0]?.textContent]).toEqual(["", "Choose a character"]);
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

const sneaking = asta.skills[0]!;
const awareness = { ...sneaking, name: "Awareness", attribute: "INT" as const, value: 9 };
const withSkills = (...skills: CharacterView["skills"]) => ({ ...asta, skills });

const rollSection = () =>
  Array.from(sheet()?.querySelectorAll("section") ?? []).find((section) => section.querySelector("h2")?.textContent === "Roll a skill");
const rollButtons = () => Array.from(rollSection()?.querySelectorAll<HTMLButtonElement>("li button") ?? []);
const skillRows = () => Array.from(rollSection()?.querySelectorAll("li span") ?? []).map((span) => span.textContent);
const rollNames = () => rollButtons().map((button) => button.getAttribute("aria-label"));
const rolls = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "roll");
const rollAlert = () => rollSection()?.querySelector('[role="alert"]')?.textContent;
const rollStatus = () => rollSection()?.querySelector('[role="status"]')?.textContent;
const checkedMode = () => ["No boon or bane", "Boon", "Bane"].filter((text) => labelled(text)?.checked);
/** what the server answers a skill roll with; the sheet reads only the outcome */
const checkResult = (outcome: CheckOutcome): CheckResult => ({ value: 14, rolls: [7], keptIndex: 0, outcome });
const answerRolls = (outcome: CheckOutcome) => (sdk.answers.roll = async () => checkResult(outcome));
/** the text of what a Roll button points to with aria-describedby */
const describedBy = (button: HTMLButtonElement) => document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent;

test("the roll section lists each skill in saved order with its value and a Roll button named after both, below a boon or bane choice", async () => {
  await mount([withSkills(sneaking, awareness)]);
  const legend = rollSection()?.querySelector("fieldset legend")?.textContent;
  const radios = Array.from(rollSection()?.querySelectorAll<HTMLInputElement>('fieldset input[type="radio"]') ?? []);
  expect([legend, radios.length, new Set(radios.map((radio) => radio.name)).size, checkedMode()]).toEqual(["Next roll", 3, 1, ["No boon or bane"]]);
  expect(skillRows()).toEqual(["Sneaking 14", "Awareness 9"]);
  expect(rollNames()).toEqual(["Roll Sneaking (14)", "Roll Awareness (9)"]);
  expect(rollButtons().map((button) => [button.textContent, button.dataset.variant])).toEqual([
    ["Roll", "outline"],
    ["Roll", "outline"],
  ]);
});

test("without skills the roll section points to the page and has no Roll button", async () => {
  await mount([withSkills()]);
  expect([rollSection()?.textContent?.includes("No skills yet. Add them on the Dragonbane page."), rollButtons().length]).toEqual([true, 0]);
});

test("a pushed skill value changes the row and the button's name", async () => {
  await mount([asta]);
  act(() => sdk.push({ type: "character", character: withSkills({ ...sneaking, value: 15 }), active: true }));
  expect([skillRows(), rollNames()]).toEqual([["Sneaking 15"], ["Roll Sneaking (15)"]]);
});

test("Roll sends only the skill's index, no value, name or mode, then says what it rolled", async () => {
  answerRolls("failure");
  await mount([withSkills(sneaking, awareness)]);
  await click(named("Roll Awareness (9)"));
  expect(rolls()).toStrictEqual([{ kind: "skill", skillIndex: 1 }]);
  expect(rollStatus()).toBe("Rolled Awareness: Failure.");
});

test.each([
  ["Boon", "boon"],
  ["Bane", "bane"],
] as const)("with %s chosen Roll sends mode %s, and after the roll the choice is back to none", async (text, mode) => {
  answerRolls("success");
  await mount([asta]);
  await click(labelled(text));
  expect(checkedMode()).toEqual([text]);
  await click(named("Roll Sneaking (14)"));
  expect(rolls()).toStrictEqual([{ kind: "skill", skillIndex: 0, mode }]);
  expect([checkedMode(), rollStatus()]).toEqual([["No boon or bane"], "Rolled Sneaking: Success."]);
});

test.each([
  ["dragon", "Rolled Sneaking: Dragon. Sneaking is marked for advancement."],
  ["demon", "Rolled Sneaking: Demon. Sneaking is marked for advancement."],
] as const)("a %s says the skill is marked for advancement", async (outcome, status) => {
  answerRolls(outcome);
  await mount([withSkills(awareness, sneaking)]);
  await click(named("Roll Sneaking (14)"));
  expect([rolls(), rollStatus()]).toEqual([[{ kind: "skill", skillIndex: 1 }], status]);
});

test("a skill name is shown trimmed, and a blank one as an unnamed skill that rolls as a check", async () => {
  await mount([withSkills({ ...sneaking, name: "  Sneaking " }, { ...awareness, name: "   " })]);
  expect([skillRows(), rollNames()]).toEqual([
    ["Sneaking 14", "Unnamed skill 9"],
    ["Roll Sneaking (14)", "Roll unnamed skill (9)"],
  ]);
  answerRolls("success");
  await click(named("Roll Sneaking (14)"));
  expect(rollStatus()).toBe("Rolled Sneaking: Success.");
  await click(named("Roll unnamed skill (9)"));
  expect(rollStatus()).toBe("Rolled a check: Success.");
  answerRolls("dragon");
  await click(named("Roll unnamed skill (9)"));
  expect(rolls()).toStrictEqual([
    { kind: "skill", skillIndex: 0 },
    { kind: "skill", skillIndex: 1 },
    { kind: "skill", skillIndex: 1 },
  ]);
  expect(rollStatus()).toBe("Rolled a check: Dragon. The skill is marked for advancement.");
});

test("a skill marked for advancement says so in its row, and a push marks or clears it without reloading", async () => {
  await mount([withSkills(sneaking, { ...awareness, advancement: true })]);
  expect([skillRows(), rollNames()]).toEqual([
    ["Sneaking 14", "Awareness 9 · marked for advancement"],
    ["Roll Sneaking (14)", "Roll Awareness (9)"],
  ]);
  act(() => sdk.push({ type: "character", character: withSkills({ ...sneaking, advancement: true }, awareness), active: true }));
  expect(skillRows()).toEqual(["Sneaking 14 · marked for advancement", "Awareness 9"]);
});

test("a second Roll before the answer sends nothing; the buttons are marked disabled, keep the focus and are not dimmed", async () => {
  const finish = holdAnswer("roll", checkResult("success"));
  await mount([asta]);
  await press(named("Roll Sneaking (14)"));
  await click(named("Roll Sneaking (14)"));
  const button = named("Roll Sneaking (14)")!;
  expect([rolls().length, button.getAttribute("aria-disabled"), button.disabled, hasFocus(button), button.style.opacity]).toEqual([1, "true", false, true, ""]);
  await finish();
  expect([button.hasAttribute("aria-disabled"), rollStatus()]).toEqual([false, "Rolled Sneaking: Success."]);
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

test("a refused roll clears the last Rolled line, shows the server's sentence with its code as an alert in the section and keeps the choice", async () => {
  let refuse = false;
  sdk.answers.roll = () => (refuse ? Promise.reject(new Error(NO_WRITE)) : Promise.resolve(checkResult("failure")));
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  expect(rollStatus()).toBe("Rolled Sneaking: Failure.");
  refuse = true;
  await click(labelled("Bane"));
  await click(named("Roll Sneaking (14)"));
  expect([rollAlert(), checkedMode(), rollStatus()]).toEqual([`Not rolled: ${NO_WRITE}`, ["Bane"], ""]);
  expect(sheetText()).not.toContain("Not saved");
});

test("a refused quick change shows no Not rolled line", async () => {
  sdk.answers["char.update"] = () => Promise.reject(new Error("Character not found."));
  await mount([asta]);
  await click(named("HP +1"));
  expect([alertText(), sheetText().includes("Not rolled")]).toEqual(["Not saved: Character not found.", false]);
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
  expect(rollStatus()).toBe("Rolled Sneaking: Success.");
  await act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId: asta.id }));
  expect([title(), rollStatus()]).toEqual(["Asta", ""]);
});

test.each([
  ["a text channel", GENERAL.id, "Rolls go to: #General"],
  ["a voice channel", GENERAL_VOICE.id, "Rolls go to: General Voice (voice chat)"],
  ["a channel the store does not list", 99, "Rolls go to: the open channel"],
])("with %s open the line above the buttons says where the roll goes, and each button points to it", async (_what, channelId, line) => {
  sdk.selectedChannelId = channelId;
  await mount([withSkills(sneaking, awareness)]);
  expect(rollButtons().map(describedBy)).toEqual([line, line]);
  expect(rollSection()?.textContent?.includes(line)).toBe(true);
  await click(named("Roll Sneaking (14)"));
  expect(rolls().length).toBe(1);
});

test("with no channel open the line says to open one, and every Roll button is dimmed, marked disabled and sends nothing", async () => {
  sdk.selectedChannelId = undefined;
  await mount([withSkills(sneaking, awareness)]);
  expect(rollButtons().map(describedBy)).toEqual(["No channel is open: open a text channel to roll.", "No channel is open: open a text channel to roll."]);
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
  expect([rollStatus(), rolls().length]).toEqual(["Rolled Sneaking: Success.", 1]);
  sdk.selectedChannelId = undefined;
  act(() => sdk.push({ type: "character", character: withSkills(sneaking), active: true }));
  expect(named("Roll Sneaking (14)")?.getAttribute("aria-disabled")).toBe("true");
  await click(named("Roll Sneaking (14)"));
  expect([rollStatus(), rolls().length]).toEqual(["Rolled Sneaking: Success.", 1]);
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

const pushGroup = () => rollSection()?.querySelector('[role="group"]') ?? undefined;
const hasPushGroup = () => pushGroup() !== undefined;
/** the visible line the group is named by */
const pushLabel = () => document.getElementById(pushGroup()?.getAttribute("aria-labelledby") ?? "")?.textContent;
const conditionChoice = () => labelled("Condition to take");
const conditionOptions = () => Array.from(conditionChoice()?.options ?? []).map((option) => [option.textContent, option.value, option.disabled]);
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

test("after a failed roll the section offers a push: a group named by its line, an empty choice, the conditions not active in order, and a locked Push", async () => {
  answerRolls("failure");
  await mount([asta]);
  expect(hasPushGroup()).toBe(false);
  await click(named("Roll Sneaking (14)"));
  expect([pushLabel(), conditionChoice()?.value]).toEqual(["Push Sneaking: take a condition", ""]);
  // Asta is dazed already.
  expect(conditionOptions()).toEqual([
    ["Choose a condition", "", true],
    ["Exhausted", "exhausted", false],
    ["Sickly", "sickly", false],
    ["Angry", "angry", false],
    ["Scared", "scared", false],
    ["Disheartened", "disheartened", false],
  ]);
  const button = named("Push Sneaking")!;
  expect([button.textContent, button.dataset.variant, button.getAttribute("aria-disabled"), button.disabled, button.style.opacity]).toEqual([
    "Push",
    "outline",
    "true",
    false,
    "0.5",
  ]);
  await click(button);
  expect(pushes()).toEqual([]);
});

test("Push sends exactly the chosen condition, a second click before the answer sends nothing, and the answer says what was pushed and ends the offer", async () => {
  await failSneaking();
  await choose(conditionChoice()!, "angry");
  expect([named("Push Sneaking")!.hasAttribute("aria-disabled"), named("Push Sneaking")!.style.opacity]).toEqual([false, ""]);
  const finish = holdAnswer("roll", checkResult("success"));
  await press(named("Push Sneaking"));
  await click(named("Push Sneaking"));
  const button = named("Push Sneaking")!;
  expect([rolls(), button.getAttribute("aria-disabled"), button.disabled, hasFocus(button), button.style.opacity]).toStrictEqual([
    [{ kind: "skill", skillIndex: 0 }, { kind: "push", condition: "angry" }],
    "true",
    false,
    true,
    "",
  ]);
  await finish();
  expect([rollStatus(), hasPushGroup(), sheetText().includes(ALL_ACTIVE)]).toEqual(["Pushed Sneaking, took Angry: Success.", false, false]);
});

test.each([
  ["failure", "Pushed Sneaking, took Angry: Failure."],
  ["dragon", "Pushed Sneaking, took Angry: Dragon. Sneaking is marked for advancement."],
  ["demon", "Pushed Sneaking, took Angry: Demon. Sneaking is marked for advancement."],
] as const)("a pushed %s says so, and a pushed roll is not offered again", async (outcome, status) => {
  await failSneaking(asta, outcome);
  await choose(conditionChoice()!, "angry");
  await click(named("Push Sneaking"));
  expect([rollStatus(), hasPushGroup()]).toEqual([status, false]);
});

test("a skill without a name is pushed as a check", async () => {
  answerFailThenPush("success");
  await mount([withSkills({ ...sneaking, name: "  " })]);
  await click(named("Roll unnamed skill (14)"));
  expect([pushLabel(), named("Push a check") !== undefined]).toEqual(["Push a check: take a condition", true]);
  await choose(conditionChoice()!, "scared");
  await click(named("Push a check"));
  expect(rollStatus()).toBe("Pushed a check, took Scared: Success.");
});

test.each(["success", "dragon", "demon"] as const)("after a %s there is no push to offer", async (outcome) => {
  answerRolls(outcome);
  await mount([asta]);
  await click(named("Roll Sneaking (14)"));
  expect([hasPushGroup(), named("Push Sneaking") === undefined, sheetText().includes(ALL_ACTIVE)]).toEqual([false, true, false]);
});

test("with all six conditions active a failed roll says it cannot be pushed instead of offering it", async () => {
  const conditions = { exhausted: true, sickly: true, dazed: true, angry: true, scared: true, disheartened: true };
  await failSneaking({ ...asta, conditions });
  expect([hasPushGroup(), named("Push Sneaking") === undefined, rollSection()?.textContent?.includes(ALL_ACTIVE)]).toEqual([false, true, true]);
});

test("the next Roll ends the offer at once, and a success leaves none", async () => {
  await failSneaking();
  const finish = holdAnswer("roll", checkResult("success"));
  await click(named("Roll Sneaking (14)"));
  expect(hasPushGroup()).toBe(false);
  await finish();
  expect([hasPushGroup(), rollStatus()]).toEqual([false, "Rolled Sneaking: Success."]);
});

test("a second failed roll offers the push afresh, with no condition chosen", async () => {
  await failSneaking();
  await choose(conditionChoice()!, "angry");
  await click(named("Roll Sneaking (14)"));
  expect([hasPushGroup(), conditionChoice()?.value]).toEqual([true, ""]);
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
  await choose(conditionChoice()!, "angry");
  await click(named("Push Sneaking"));
  expect([hasPushGroup(), rollAlert(), rollStatus()]).toEqual([false, `Not rolled: ${NO_PUSH}`, ""]);
});

test("a push refused with ROLL_NO_PUSH in German ends the offer too, as it arrives between a change of language and the server reading it", async () => {
  const german = "ROLL_NO_PUSH: Es gibt keinen misslungenen Wurf zum Strapazieren. Würfle zuerst eine Fertigkeit.";
  await failSneaking();
  sdk.answers.roll = () => Promise.reject(new Error(german));
  await choose(conditionChoice()!, "angry");
  await click(named("Push Sneaking"));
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
  await choose(conditionChoice()!, "angry");
  await click(named("Push Sneaking"));
  const alert = rollSection()!.querySelector('[role="alert"]')!;
  expect([hasPushGroup(), rollAlert(), Boolean(pushGroup()!.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING)]).toEqual([
    true,
    `Not rolled: ${message}`,
    true,
  ]);
  sdk.answers.roll = async () => checkResult("failure");
  await click(named("Push Sneaking"));
  expect([pushes().length, rollAlert(), rollStatus()]).toEqual([2, undefined, "Pushed Sneaking, took Angry: Failure."]);
});

test("a character push that makes the chosen condition active takes it out of the choice, which is empty again; another one keeps the choice", async () => {
  await failSneaking();
  await choose(conditionChoice()!, "angry");
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: { ...asta.conditions, scared: true } }, active: true }));
  expect([conditionChoice()!.value, conditionOptions().map(([text]) => text)]).toEqual(["angry", ["Choose a condition", "Exhausted", "Sickly", "Angry", "Disheartened"]]);
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: { ...asta.conditions, scared: true, angry: true } }, active: true }));
  expect([conditionChoice()!.value, conditionOptions().map(([text]) => text), named("Push Sneaking")!.getAttribute("aria-disabled")]).toEqual([
    "",
    ["Choose a condition", "Exhausted", "Sickly", "Disheartened"],
    "true",
  ]);
  await click(named("Push Sneaking"));
  expect(pushes()).toEqual([]);
});

test("with the offer shown, its choice and Push button follow the Roll buttons", async () => {
  sdk.hotkeysEnabled = true;
  answerRolls("failure");
  await mount([asta, brann]);
  await click(named("Roll Sneaking (14)"));
  const controls = Array.from(sheet()!.querySelectorAll<HTMLInputElement>("input, select, textarea, button"));
  const usable = controls.filter((control) => !control.disabled && !control.readOnly);
  const nameOf = (control: HTMLElement) =>
    control.getAttribute("aria-label") ?? sheet()!.querySelector(`label[for="${control.id}"]`)?.textContent ?? control.textContent;
  expect(usable.map(nameOf)).toEqual([
    "Active character",
    "HP −1",
    "HP +1",
    "WP −1",
    "WP +1",
    "Exhausted",
    "Sickly",
    "Dazed",
    "Angry",
    "Scared",
    "Disheartened",
    "No boon or bane",
    "Boon",
    "Bane",
    "Roll Sneaking (14)",
    "Condition to take",
    "Push Sneaking",
    "Not bound",
  ]);
  expect(describedBy(named("Push Sneaking")!)).toBe("Rolls go to: #General");
});

test("after a push the condition's quick change shows the value the character push brings", async () => {
  await failSneaking();
  await choose(conditionChoice()!, "angry");
  await click(named("Push Sneaking"));
  expect(labelled("Angry")!.checked).toBe(false);
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: { ...asta.conditions, angry: true } }, active: true }));
  expect([labelled("Angry")!.checked, labelled("Dazed")!.checked, rollStatus()]).toEqual([true, true, "Pushed Sneaking, took Angry: Success."]);
});
