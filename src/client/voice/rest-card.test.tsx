import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { CharacterView, ConditionKey, RestResult } from "../../contract";
import { sampleCharacter } from "../sample-character";
import { resetUserData, sdk, setUserData } from "../sdk-mock";
import { englishIn, shownTexts } from "../text-sweep";
import { back, card, click, closeStage, focusedName, named, openSheet, panel, press, pressEscape, resetStage, sheet, tab } from "./stage";

const withConditions = (...active: ConditionKey[]) =>
  Object.fromEntries((["exhausted", "sickly", "dazed", "angry", "scared", "disheartened"] as const).map((key) => [key, active.includes(key)])) as CharacterView["conditions"];
const asta = sampleCharacter({ active: true, conditions: withConditions("scared") });
const GAINED: RestResult = { rest: "stretch", hp: 4, wp: 2, healed: ["scared"], posted: true };

beforeEach(() => {
  resetStage();
  resetUserData();
  sdk.answers.roll = async () => GAINED;
});
afterEach(() => {
  closeStage();
  resetUserData();
});

const buttons = (scope: ParentNode | undefined) => Array.from(scope?.querySelectorAll("button") ?? []);
const restButton = () => sheet()!.querySelector<HTMLButtonElement>('[data-card="rest-0"]')!;
const starting = (label: string) => buttons(card()).find((button) => button.textContent!.startsWith(label))!;
async function openRests(character = asta) {
  await openSheet([character]);
  await press(restButton());
}
const labels = () => buttons(card()).map((button) => button.textContent);
const locks = () => buttons(card()).slice(1).map((button) => button.getAttribute("aria-disabled"));
/** the texts a button points to as its description */
const reasons = (button: Element) => button.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)?.textContent);
const choice = () => card()!.querySelector("select");
const pick = (key: ConditionKey) =>
  act(async () => {
    choice()!.value = key;
    choice()!.dispatchEvent(new Event("change", { bubbles: true }));
  });
const sent = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "roll");
const status = () => sheet()!.querySelector('[role="status"]')!.textContent;

test("Rest stands in the line of the character choice and opens its card in place of the tab and of the next roll's choice, with the focus on the title", async () => {
  await openSheet([asta]);
  expect([restButton().textContent, restButton().parentElement!.querySelector("select")?.value, restButton().getAttribute("aria-expanded")]).toEqual(["Rest", asta.id, "false"]);
  await press(restButton());
  expect([focusedName(), restButton().getAttribute("aria-expanded"), panel()!.querySelector('[role="radiogroup"]') === null, named("Roll Sneaking (14)") === undefined]).toEqual(["Rest", "true", true, true]);
  expect(document.activeElement?.tagName).toBe("H3");
  expect(labels()).toEqual(["Back", "Round rest · d6 WP", "Stretch rest · d6 HP, d6 WP", "Shift rest · everything"]);
  expect(card()!.textContent).toContain("Rolls go to: #General");
});

test("without an active character there is no Rest button", async () => {
  await openSheet([{ ...asta, active: false }]);
  expect(restButton() === null).toBe(true);
});

test("Back, Escape and Rest itself close the card and leave the focus on Rest; a tab closes it with the focus on the tab", async () => {
  await openRests();
  await press(back());
  expect([card() === undefined, document.activeElement === restButton()]).toEqual([true, true]);

  await press(restButton());
  expect([await pressEscape(), card() === undefined, document.activeElement === restButton()]).toEqual([true, true, true]);

  await press(restButton());
  await press(restButton());
  expect([card() === undefined, document.activeElement === restButton()]).toEqual([true, true]);

  await press(restButton());
  await press(tab("Fight"));
  expect([card() === undefined, document.activeElement === tab("Fight")]).toEqual([true, true]);
});

test("over an open card of an entry Rest shows the rests with the focus on their title", async () => {
  await openSheet([asta]);
  await press(named("Card: Sneaking"));
  await press(restButton());
  expect([labels().length, document.activeElement?.tagName, focusedName()]).toEqual([4, "H3", "Rest"]);
});

test("one active condition is picked already, with several the stretch rest waits for a choice, without any the choice is gone", async () => {
  await openRests();
  expect([choice()!.value, Array.from(choice()!.options, ({ text }) => text), locks()]).toEqual(["scared", ["Scared"], [null, null, null]]);

  await openRests({ ...asta, conditions: withConditions("angry", "scared") });
  expect([choice()!.value, Array.from(choice()!.options, ({ text }) => text), locks()]).toEqual(["", ["Choose one", "Angry", "Scared"], [null, "true", null]]);
  expect(reasons(starting("Stretch"))).toContain("Choose the condition to heal first.");
  await click(starting("Stretch"));
  expect(sent()).toEqual([]);
  await pick("angry");
  expect(locks()).toEqual([null, null, null]);
  await click(starting("Stretch"));
  expect(sent()).toEqual([{ kind: "rest", rest: "stretch", tended: false, condition: "angry" }]);

  await openRests({ ...asta, conditions: withConditions() });
  expect([choice() === null, card()!.textContent!.includes("No condition to heal."), locks()]).toEqual([true, true, [null, null, null]]);
});

test("the switch turns the HP dice into 2d6, is sent with the stretch rest and goes back after it; the other rests send only their kind", async () => {
  await openRests();
  const tended = () => card()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  await click(tended());
  expect([tended().parentElement!.textContent, starting("Stretch").textContent]).toEqual(["Someone tends to me (2d6 HP)", "Stretch rest · 2d6 HP, d6 WP"]);
  await click(starting("Stretch"));
  expect([tended().checked, starting("Stretch").textContent]).toEqual([false, "Stretch rest · d6 HP, d6 WP"]);
  await click(starting("Round"));
  await click(starting("Shift"));
  expect(sent()).toEqual([
    { kind: "rest", rest: "stretch", tended: true, condition: "scared" },
    { kind: "rest", rest: "round" },
    { kind: "rest", rest: "shift" },
  ]);
});

test("without an open channel every rest is locked and dimmed and says why", async () => {
  sdk.selectedChannelId = undefined;
  await openRests();
  expect([locks(), starting("Shift").style.opacity]).toEqual([["true", "true", "true"], "0.5"]);
  expect(reasons(starting("Shift"))).toEqual(["No channel is open: open a text channel to roll."]);
  for (const label of ["Round", "Stretch", "Shift"]) await click(starting(label));
  expect(sent()).toEqual([]);
});

test("at 0 HP every rest is locked and dimmed and says why, and HP above 0 unlocks them", async () => {
  await openRests({ ...asta, hp: { current: 0, max: 14 } });
  expect([locks(), starting("Round").style.opacity]).toEqual([["true", "true", "true"], "0.5"]);
  expect(reasons(starting("Round"))).toContain("At 0 HP your character cannot rest. Death rolls come first, in the tab Skills or Fight.");
  for (const label of ["Round", "Stretch", "Shift"]) await click(starting(label));
  expect(sent()).toEqual([]);
  act(() => sdk.push({ type: "character", character: { ...asta, hp: { current: 1, max: 14 } }, active: true }));
  expect([locks(), card()!.textContent!.includes("Death rolls")]).toEqual([[null, null, null], false]);
});

test("while a rest is on its way every rest is locked but not dimmed, keeps the focus and sends nothing more; the second click of a double click rests no second time", async () => {
  const answer = Promise.withResolvers<RestResult>();
  sdk.answers.roll = () => answer.promise;
  await openRests();
  await press(starting("Round"));
  expect([locks(), starting("Round").style.opacity, document.activeElement === starting("Round")]).toEqual([["true", "true", "true"], "", true]);
  await click(starting("Shift"));
  expect(sent()).toHaveLength(1);
  await act(async () => answer.resolve({ rest: "round", wp: 3, healed: [], posted: true }));
  expect([locks(), status(), document.activeElement === starting("Round")]).toEqual([[null, null, null], "Round rest: +3 WP", true]);
  await act(async () => starting("Round").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 })));
  expect(sent()).toHaveLength(1);
});

test("the result shows in the head what was gained, says when the channel did not hear of it, and ends an offer to push; a refused rest leaves the offer and says why", async () => {
  sdk.answers.roll = async () => ({ value: 14, rolls: [17], keptIndex: 0, outcome: "failure" });
  await openSheet([asta]);
  await click(named("Roll Sneaking (14)"));
  const offered = () => sheet()!.textContent!.includes("Push the roll and take a condition:");
  await press(restButton());
  sdk.answers.roll = () => Promise.reject(new Error("ROLL_NO_WRITE: Not here."));
  await click(starting("Stretch"));
  expect([offered(), sheet()!.querySelector('[role="alert"]')?.textContent]).toEqual([true, "Not rolled: ROLL_NO_WRITE: Not here."]);

  sdk.answers.roll = async () => ({ ...GAINED, posted: false });
  await click(starting("Stretch"));
  expect([offered(), status()]).toEqual([false, "Stretch rest: +4 HP, +2 WP, no longer scared. Saved, but the channel did not get the message."]);
});

test("a condition healed while it was picked leaves the choice open again", async () => {
  await openRests({ ...asta, conditions: withConditions("dazed", "angry", "scared") });
  await pick("angry");
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: withConditions("dazed", "scared") }, active: true }));
  expect([choice()!.value, locks()]).toEqual(["", [null, "true", null]]);
});

test("after a rest the condition is picked anew, also when the healed one is back", async () => {
  await openRests({ ...asta, conditions: withConditions("angry", "scared") });
  await pick("scared");
  await click(starting("Stretch"));
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: withConditions("angry") }, active: true }));
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: withConditions("angry", "scared") }, active: true }));
  expect([choice()!.value, locks()]).toEqual(["", [null, "true", null]]);
});

test("a refused rest keeps the switch and the picked condition and takes the earlier result away", async () => {
  await openRests({ ...asta, conditions: withConditions("angry", "scared") });
  await click(starting("Round"));
  expect(status()).toStartWith("Stretch rest: ");
  await pick("angry");
  await click(card()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
  sdk.answers.roll = () => Promise.reject(new Error("ROLL_NO_WRITE: Not here."));
  await click(starting("Stretch"));
  expect([card()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked, choice()!.value, status()]).toEqual([true, "angry", ""]);
});

test("the button does not move when the rest heals the last condition: the line above it stays as high", async () => {
  await openRests();
  const line = () => starting("Stretch").previousElementSibling!.previousElementSibling as HTMLElement;
  const before = [line().querySelector("select") !== null, line().style.minHeight];
  act(() => sdk.push({ type: "character", character: { ...asta, conditions: withConditions() }, active: true }));
  expect([before, [line().textContent, line().style.minHeight]]).toEqual([
    [true, "36px"],
    ["No condition to heal.", "36px"],
  ]);
});

test("in German the card, its buttons and the result are German", async () => {
  await openRests({ ...asta, name: "Asta", hp: { current: 0, max: 14 }, conditions: withConditions("angry", "scared") });
  act(() => setUserData({ language: "de" }));
  expect(labels()).toEqual(["Zurück", "Rundenrast · W6 WP", "Kurze Rast · W6 TP, W6 WP", "Lange Rast · alles"]);
  expect(card()!.textContent).toContain("Jemand versorgt mich (2W6 TP)");
  expect(englishIn(shownTexts(card()!))).toEqual([]);

  act(() => sdk.push({ type: "character", character: asta, active: true }));
  await click(starting("Kurze Rast"));
  expect(status()).toBe("Kurze Rast: +4 TP, +2 WP, nicht mehr verängstigt");
});
