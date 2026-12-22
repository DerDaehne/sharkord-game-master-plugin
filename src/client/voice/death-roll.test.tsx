import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { CharacterPatch, CharacterView, CheckMode } from "../../contract";
import type { CheckOutcome, CheckResult } from "../../dice/check";
import { applyPatch } from "../../server/character-schema";
import { sampleCharacter } from "../sample-character";
import { resetUserData, sdk, setUserData } from "../sdk-mock";
import { englishIn, shownTexts } from "../text-sweep";
import { card, click, closeStage, focusedName, named, openSheet, panel, press, resetStage, sheet, tab } from "./stage";

const asta = sampleCharacter({ active: true });
/** at 0 HP with this many successes and failures */
const dying = (successes = 0, failures = 0): CharacterView => ({ ...asta, hp: { current: 0, max: 14 }, deathRolls: { successes, failures } });
const FACES = { success: 9, failure: 15, dragon: 1, demon: 20 };
const result = (outcome: CheckOutcome): CheckResult => ({ value: 14, rolls: [FACES[outcome]], keptIndex: 0, outcome });
const answerRolls = (outcome: CheckOutcome) => (sdk.answers.roll = async () => result(outcome));
const pushed = (character: CharacterView) => act(() => sdk.push({ type: "character", character, active: true }));

beforeEach(() => {
  resetStage();
  resetUserData();
  answerRolls("success");
});
afterEach(() => {
  closeStage();
  resetUserData();
});

const NAME = "Roll death roll (CON 14)";
const deathRoll = () => Array.from(panel()!.querySelectorAll("button")).find((button) => /^(Roll death roll|Todeswurf)/.test(button.getAttribute("aria-label") ?? ""));
/** its label, its right side, its name, whether it is locked and whether it is dimmed */
const shown = () => {
  const button = deathRoll();
  return button && [...Array.from(button.children, (part) => part.textContent), button.getAttribute("aria-label"), button.getAttribute("aria-disabled"), button.style.opacity];
};
const sent = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "roll");
const status = () => sheet()!.querySelector('[role="status"]')!.textContent;
const alerts = () => Array.from(sheet()!.querySelectorAll('[role="alert"]'), (alert) => alert.textContent);
const option = (text: string) => Array.from(panel()!.querySelectorAll<HTMLElement>('[role="radio"]')).find((radio) => radio.textContent === text);
const chosen = () => panel()!.querySelector('[aria-checked="true"]')?.textContent;
const offersPush = () => sheet()!.textContent!.includes("Push the roll and take a condition:");
/** saves as the server does, HP above 0 resetting both counts */
function answerUpdates(character: CharacterView) {
  const { active, ...record } = character;
  let stored = record;
  sdk.answers["char.update"] = async (payload) => ({ ...(stored = applyPatch(stored, (payload as { patch: CharacterPatch }).patch)), active });
}

test.each(["Skills", "Fight"])("at 0 HP the tab %s has the death roll below the channel line and above its content, over the whole width", async (name) => {
  await openSheet([dying()]);
  await click(tab(name));
  expect(shown()).toEqual(["Death roll", "CON 14", NAME, null, ""]);
  const setup = panel()!.firstElementChild!;
  expect(Array.from(setup.children, (part) => part.textContent)).toEqual(["Next roll", "No boon or baneBoonBane", "Rolls go to: #General", "Death rollCON 14"]);
  const button = deathRoll()!;
  expect([button.dataset.variant, button.style.width, button.style.justifyContent]).toEqual(["outline", "100%", "space-between"]);
  expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe("Rolls go to: #General");
});

test("at 0 HP the death roll comes after the choice of the next roll and before the skills in reading order", async () => {
  await openSheet([dying()]);
  expect(Array.from(panel()!.querySelectorAll("button"), (button) => button.getAttribute("aria-label") ?? button.textContent).slice(0, 6)).toEqual([
    "No boon or bane",
    "Boon",
    "Bane",
    NAME,
    "Roll Sneaking (14)",
    "Card: Sneaking",
  ]);
});

test("above 0 HP there is no death roll, and a push that heals takes it away", async () => {
  await openSheet([asta]);
  expect(deathRoll() === undefined).toBe(true);
  pushed(dying());
  expect(deathRoll() === undefined).toBe(false);
  pushed({ ...asta, hp: { current: 1, max: 14 } });
  expect(deathRoll() === undefined).toBe(true);
});

test.each<[string, CheckMode | undefined]>([
  ["No boon or bane", undefined],
  ["Boon", "boon"],
  ["Bane", "bane"],
])("with %s chosen a click sends the death roll with that and nothing else, and the choice goes back", async (label, mode) => {
  await openSheet([dying()]);
  await click(option(label));
  await click(deathRoll());
  expect(sent()).toEqual([mode ? { kind: "deathRoll", mode } : { kind: "deathRoll" }]);
  expect(chosen()).toBe("No boon or bane");
});

test.each([
  ["success", "Rolled a death roll (CON 14): 9 · Success"],
  ["failure", "Rolled a death roll (CON 14): 15 · Failure"],
  ["dragon", "Rolled a death roll (CON 14): 1 · Dragon · counts as two successes"],
  ["demon", "Rolled a death roll (CON 14): 20 · Demon · counts as two failures"],
] as const)("after a %s the result says so, without a mark for advancement, an offer to push or a word about pushing", async (outcome, text) => {
  answerRolls(outcome);
  await openSheet([dying()]);
  await click(deathRoll());
  expect([status(), offersPush(), sheet()!.textContent!.includes("cannot be pushed")]).toEqual([text, false, false]);
});

test("the result names the CON and the kept die of the server's answer", async () => {
  sdk.answers.roll = async () => ({ value: 11, mode: "bane", rolls: [4, 12], keptIndex: 1, outcome: "failure" });
  await openSheet([dying()]);
  await click(deathRoll());
  expect(status()).toBe("Rolled a death roll (CON 11): 12 · Failure");
});

test("a death roll ends the offer to push a failed skill roll", async () => {
  await openSheet([dying()]);
  answerRolls("failure");
  await click(named("Roll Sneaking (14)"));
  const before = offersPush();
  await click(deathRoll());
  expect([before, offersPush()]).toEqual([true, false]);
});

test("a refused death roll shows the server's sentence and keeps the choice", async () => {
  sdk.answers.roll = () => Promise.reject(new Error("ROLL_NOT_DYING: Death rolls are only for a character at 0 HP."));
  await openSheet([dying()]);
  await click(option("Bane"));
  await click(deathRoll());
  expect([alerts(), status(), chosen()]).toEqual([["Not rolled: ROLL_NOT_DYING: Death rolls are only for a character at 0 HP."], "", "Bane"]);
});

test("without a channel the death roll is locked and dimmed and sends nothing", async () => {
  sdk.selectedChannelId = undefined;
  await openSheet([dying()]);
  expect(shown()).toEqual(["Death roll", "CON 14", NAME, "true", "0.5"]);
  await click(deathRoll());
  expect(sent()).toEqual([]);
});

test.each([
  [3, 1],
  [1, 3],
])("with %i successes and %i failures the death roll says it is decided, is locked and dimmed and sends nothing", async (successes, failures) => {
  await openSheet([dying(successes, failures)]);
  expect(shown()).toEqual(["Death roll", "decided", "Roll death roll (decided)", "true", "0.5"]);
  await click(deathRoll());
  expect(sent()).toEqual([]);
});

test("the last result goes while the next death roll is on its way", async () => {
  await openSheet([dying()]);
  await click(deathRoll());
  expect(status()).toBe("Rolled a death roll (CON 14): 9 · Success");
  const answer = Promise.withResolvers<CheckResult>();
  sdk.answers.roll = () => answer.promise;
  await click(deathRoll());
  expect(status()).toBe("");
  await act(async () => answer.resolve(result("failure")));
  expect(status()).toBe("Rolled a death roll (CON 14): 15 · Failure");
});

test("while a roll is on its way the death roll is locked but not dimmed, keeps the focus and sends nothing more", async () => {
  const answer = Promise.withResolvers<CheckResult>();
  sdk.answers.roll = () => answer.promise;
  await openSheet([dying()]);
  await press(deathRoll());
  await click(deathRoll());
  expect([shown(), focusedName(), deathRoll()!.disabled, sent().length]).toEqual([["Death roll", "CON 14", NAME, "true", ""], NAME, false, 1]);
  await act(async () => answer.resolve(result("success")));
  expect([shown()!.at(-2), focusedName()]).toEqual([null, NAME]);
});

test("the second click of a double click and a held Enter roll no second time", async () => {
  await openSheet([dying()]);
  const clickWith = (detail: number) => act(async () => void deathRoll()!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail })));
  await clickWith(1);
  await clickWith(2);
  expect(sent()).toHaveLength(1);
  const presses = [false, true].map((repeat) => deathRoll()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true })));
  expect(presses).toEqual([true, false]);
});

test("a failure taken back on its circle frees a decided death roll", async () => {
  await openSheet([dying(0, 3)]);
  answerUpdates(dying(0, 3));
  const before = shown()![1];
  await click(named("Death roll failures: 3 of 3"));
  expect([before, shown()]).toEqual(["decided", ["Death roll", "CON 14", NAME, null, ""]]);
  await click(deathRoll());
  expect(sent()).toEqual([{ kind: "deathRoll" }]);
});

test("HP typed above 0 takes the death roll away and both counts back to 0", async () => {
  await openSheet([dying(1, 3)]);
  answerUpdates(dying(1, 3));
  const hp = sheet()!.querySelector<HTMLInputElement>('input[type="number"]')!;
  const setHp = async (value: string) => {
    await act(async () => {
      hp.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(hp, value);
      hp.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => void hp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  };
  await setHp("3");
  expect([deathRoll() === undefined, hp.value]).toEqual([true, "3"]);
  await setHp("0");
  expect(shown()).toEqual(["Death roll", "CON 14", NAME, null, ""]);
  expect(sheet()!.textContent).toContain("Death rolls: 0/3 successes, 0/3 failures");
});

test("healing that takes the death roll away from under the focus hands it to the choice of the next roll, and leaves it where it is otherwise", async () => {
  await openSheet([dying()]);
  deathRoll()!.focus();
  const healed = { ...asta, hp: { current: 1, max: 14 } };
  pushed(healed);
  expect(focusedName()).toBe("No boon or bane");
  pushed(dying());
  named("WP −1")!.focus();
  // React gives a focus taken during its update back, so only the blur tells of it.
  let blurs = 0;
  named("WP −1")!.addEventListener("blur", () => blurs++);
  pushed(healed);
  expect([focusedName(), blurs]).toEqual(["WP −1", 0]);
});

test("the rest card at 0 HP names the tabs that hold the death roll, and a click on one shows it", async () => {
  await openSheet([dying()]);
  await click(sheet()!.querySelector<HTMLElement>('[data-card="rest-0"]')!);
  expect([card()!.textContent!.includes("Death rolls come first, in the tab Skills or Fight."), deathRoll() === undefined]).toEqual([true, true]);
  await click(tab("Skills"));
  expect(deathRoll() === undefined).toBe(false);
});

test.each([
  ["dragon", "Todeswurf (KON 14): 1 · Drache · zählt als zwei Erfolge"],
  ["demon", "Todeswurf (KON 14): 20 · Dämon · zählt als zwei Fehlschläge"],
  ["success", "Todeswurf (KON 14): 9 · Erfolg"],
] as const)("in German the death roll and its %s read German, and no English text", async (outcome, text) => {
  answerRolls(outcome);
  await openSheet([dying()]);
  act(() => setUserData({ language: "de" }));
  expect(shown()).toEqual(["Todeswurf", "KON 14", "Todeswurf würfeln (KON 14)", null, ""]);
  await click(deathRoll());
  expect([status(), englishIn(shownTexts(sheet()!))]).toEqual([text, []]);
  pushed(dying(3, 0));
  expect(shown()).toEqual(["Todeswurf", "entschieden", "Todeswurf würfeln (entschieden)", "true", "0.5"]);
  expect(englishIn(shownTexts(sheet()!))).toEqual([]);
});
