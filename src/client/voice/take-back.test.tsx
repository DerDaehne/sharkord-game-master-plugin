import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { ROLL_NOT_LAST, type RollPayload, type TakenBack } from "../../contract";
import { sampleCharacter } from "../sample-character";
import { resetUserData, sdk, setUserData } from "../sdk-mock";
import { englishIn, shownTexts } from "../text-sweep";
import { click, closeStage, focusedName, named, openSheet, press, resetStage, sheet, tab } from "./stage";

const asta = sampleCharacter({ active: true, skills: [{ name: "Sneaking", attribute: "AGL", value: 14, trained: true, advancement: false }] });
const CLEAN: TakenBack = { kept: [], marked: true };

/** the server: rolls get the ids r1, r2, ... and the outcome asked for */
let nextId: number;
let outcome: "success" | "failure";
let takeBackAnswer: () => Promise<TakenBack>;

beforeEach(() => {
  resetStage();
  resetUserData();
  nextId = 0;
  outcome = "success";
  takeBackAnswer = async () => CLEAN;
  sdk.answers.roll = async (payload) => {
    if ((payload as RollPayload).kind === "takeBack") return takeBackAnswer();
    nextId += 1;
    return { value: 14, rolls: [outcome === "success" ? 7 : 17], keptIndex: 0, outcome, rollId: `r${nextId}` };
  };
});
afterEach(() => {
  closeStage();
  resetUserData();
});

const buttons = () => Array.from(sheet()!.querySelectorAll("button"));
const takeBackButton = () => buttons().find((button) => /^(Take back|Zurücknehmen)$/.test(button.textContent!));
const offered = () => Array.from(sheet()!.querySelectorAll<HTMLElement>('[role="status"] ~ div [role="group"] button'), (button) => button.textContent);
const pushWith = (name: string) => Array.from(sheet()!.querySelectorAll<HTMLElement>('[role="status"] ~ div [role="group"] button')).find((button) => button.textContent === name);
const status = () => sheet()!.querySelector('[role="status"]')!.textContent!.trim();
const alerts = () => Array.from(sheet()!.querySelectorAll('[role="alert"]'), (alert) => alert.textContent);
const rollSneaking = () => press(named("Roll Sneaking (14)"));
const sent = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "roll") as RollPayload[];
const takenBack = () => sent().flatMap((payload) => (payload.kind === "takeBack" ? [payload.rollId] : []));
/** holds the server's answer to taking back until the returned function is called */
function hold() {
  let finish = (_answer: TakenBack) => {};
  takeBackAnswer = () => new Promise((resolve) => (finish = resolve));
  return () => act(async () => finish(CLEAN));
}

test("the button stands beside the result only once there is one, described by it, and takes back the roll shown", async () => {
  await openSheet([asta]);
  expect(takeBackButton() === undefined).toBe(true);
  await rollSneaking();
  await rollSneaking();
  const describedBy = takeBackButton()!.getAttribute("aria-describedby")!;
  expect(document.getElementById(describedBy)?.textContent).toBe("Rolled Sneaking (14): 7 · Success");
  await press(takeBackButton());
  expect([takenBack(), status(), takeBackButton() === undefined]).toEqual([["r2"], "Taken back: Rolled Sneaking (14): 7 · Success", true]);
});

test("a second click before the answer sends nothing, and no roll starts meanwhile", async () => {
  await openSheet([asta]);
  await rollSneaking();
  const finish = hold();
  await press(takeBackButton());
  await click(takeBackButton());
  await rollSneaking();
  expect([sent().length, takeBackButton()!.getAttribute("aria-disabled")]).toEqual([2, "true"]);
  await finish();
  expect([takenBack(), takeBackButton() === undefined]).toEqual([["r1"], true]);
});

test("while a new roll runs there is no button for the old one", async () => {
  await openSheet([asta]);
  await rollSneaking();
  sdk.answers.roll = () => new Promise(() => {});
  await rollSneaking();
  expect(takeBackButton() === undefined).toBe(true);
});

test("a held key does not take back: its repeats are swallowed", async () => {
  await openSheet([asta]);
  await rollSneaking();
  const repeat = new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true });
  await act(async () => takeBackButton()!.dispatchEvent(repeat));
  expect(repeat.defaultPrevented).toBe(true);
});

test("the focus stays in the sheet when the button goes", async () => {
  await openSheet([asta]);
  await rollSneaking();
  await press(takeBackButton());
  expect([focusedName(), sheet()!.contains(document.activeElement)]).toEqual(["Skills", true]);
});

test("after a push is taken back the failed check stands again and can be pushed again, without a button of its own", async () => {
  outcome = "failure";
  await openSheet([asta]);
  await rollSneaking();
  const before = offered();
  await press(pushWith("Angry"));
  expect(offered()).toEqual([]);
  await press(takeBackButton());
  expect([status(), offered(), takeBackButton() === undefined]).toEqual(["Push taken back. Rolled Sneaking (14): 17 · Failure", before, true]);
  await press(pushWith("Sickly"));
  expect(sent().at(-1)).toEqual({ kind: "push", condition: "sickly" });
});

test("a failed check taken back is offered for a push no longer", async () => {
  outcome = "failure";
  await openSheet([asta]);
  await rollSneaking();
  await press(takeBackButton());
  expect(offered()).toEqual([]);
});

test("what the server kept is named, each value as the sheet calls it, and so is a message left unmarked", async () => {
  takeBackAnswer = async () => ({ kept: ["hp", "successes", "scared", { advancement: "Sneaking" }], marked: false });
  await openSheet([asta]);
  await rollSneaking();
  await press(takeBackButton());
  expect(status()).toBe(
    "Taken back: Rolled Sneaking (14): 7 · Success Not reset, as it changed in the meantime: HP, Death roll successes, Scared, mark of Sneaking. The message in the channel could not be marked as taken back.",
  );
});

test("a refusal says that nothing was taken back; the button stays to try again unless the roll is no longer the last", async () => {
  takeBackAnswer = () => Promise.reject(new Error("Disk full."));
  await openSheet([asta]);
  await rollSneaking();
  await press(takeBackButton());
  expect([alerts(), takeBackButton() !== undefined]).toEqual([["Not taken back: Disk full."], true]);
  takeBackAnswer = () => Promise.reject(new Error(ROLL_NOT_LAST));
  await press(takeBackButton());
  expect([alerts(), takeBackButton() === undefined, status()]).toEqual([[`Not taken back: ${ROLL_NOT_LAST}`], true, "Rolled Sneaking (14): 7 · Success"]);
});

test("the button works without an open channel", async () => {
  await openSheet([asta]);
  await rollSneaking();
  sdk.selectedChannelId = undefined;
  await press(tab("Fight"));
  await press(takeBackButton());
  expect(takenBack()).toEqual(["r1"]);
});

test("in German the button, the taken back roll and what stayed carry no English text", async () => {
  takeBackAnswer = async () => ({ kept: ["hp"], marked: false });
  await openSheet([asta]);
  await act(async () => setUserData({ language: "de" }));
  await press(named("Würfeln: Sneaking (14)"));
  expect(takeBackButton()?.textContent).toBe("Zurücknehmen");
  await press(takeBackButton());
  expect(status()).toStartWith("Zurückgenommen: Sneaking (14) gewürfelt: 7 · Erfolg Nicht zurückgesetzt, weil inzwischen geändert: TP.");
  expect(englishIn(shownTexts(sheet()!).filter((text) => !text.includes("Sneaking")))).toEqual([]);
});

test("the next roll replaces what was said about the one taken back", async () => {
  await openSheet([asta]);
  await rollSneaking();
  await press(takeBackButton());
  await rollSneaking();
  expect(status()).toBe("Rolled Sneaking (14): 7 · Success");
});
