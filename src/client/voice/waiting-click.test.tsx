import "../test-dom";
import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { act } from "react";
import type { CharacterPatch, CharacterView } from "../../contract";
import { withPatch } from "../character-list";
import { sampleCharacter } from "../sample-character";
import { sdk } from "../sdk-mock";
import { click, closeStage, named, openSheet, panel, resetStage, sheet, tab, toggleSheet } from "./stage";

const asta = sampleCharacter({
  active: true,
  hp: { current: 14, max: 14 },
  wp: { current: 2, max: 11 },
  gear: [{ name: "Rope", quantity: 1 }],
  skills: [{ name: "Sneaking", attribute: "AGL", value: 14, trained: true, advancement: false }],
});
const brann = sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000002", name: "Brann", active: false });

/** what the server holds */
let stored: CharacterView;
/** the updates that wait for their answer, oldest first */
let held: { answer: () => void; refuse: (message: string) => void }[];

beforeEach(() => {
  resetStage();
  held = [];
});
afterEach(() => {
  setSystemTime();
  closeStage();
});

/** opens the sheet on a server that answers each update only when told to */
async function open(character: CharacterView = asta) {
  stored = character;
  sdk.answers["char.update"] = (payload) =>
    new Promise((resolve, reject) =>
      held.push({
        answer: () => resolve((stored = withPatch(stored, (payload as { patch: CharacterPatch }).patch))),
        refuse: (message) => reject(new Error(message)),
      }),
    );
  await openSheet([character, brann]);
}

const answerNext = () => act(async () => held.shift()!.answer());
const refuseNext = () => act(async () => held.shift()!.refuse("The server is busy."));
const sent = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "char.update").map((payload) => (payload as { patch: CharacterPatch }).patch);
const field = (label: string) => {
  const found = Array.from(sheet()!.querySelectorAll("label")).find((candidate) => candidate.textContent === label);
  return document.getElementById(found!.htmlFor) as HTMLInputElement;
};
const button = (text: string) => Array.from(sheet()!.querySelectorAll("button")).find((candidate) => candidate.textContent === text);
const alertText = () => sheet()!.querySelector('[role="alert"]')?.textContent;

async function type(label: string, value: string) {
  const input = field(label);
  await act(async () => input.focus());
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const leave = () => act(async () => (document.activeElement as HTMLElement).blur());
const pushChange = (patch: CharacterPatch) => {
  stored = withPatch(stored, patch);
  return act(async () => sdk.push({ type: "character", character: stored, active: true }));
};
/** a click as the mouse makes it: the focus moves first, which saves what was typed */
async function press(target: HTMLElement | undefined) {
  await act(async () => target!.focus());
  await click(target);
}

type Case = { name: string; tab?: string; label: string; typed: string; first: CharacterPatch; target: () => HTMLElement | undefined; second: CharacterPatch };

const CASES: Case[] = [
  { name: "HP +1, locked at the old value", label: "HP", typed: "7", first: { hp: { current: 7 } }, target: () => named("HP +1"), second: { hp: { current: 8 } } },
  { name: "HP −1", label: "HP", typed: "7", first: { hp: { current: 7 } }, target: () => named("HP −1"), second: { hp: { current: 6 } } },
  { name: "a condition", label: "HP", typed: "7", first: { hp: { current: 7 } }, target: () => button("Exhausted"), second: { conditions: { exhausted: true } } },
  { name: "Use, short of WP before", label: "WP", typed: "9", first: { wp: { current: 9 } }, target: () => button("Use · 3 WP"), second: { wp: { current: 6 } } },
  { name: "a quantity", tab: "Gear", label: "Gold", typed: "5", first: { coins: { gold: 5 } }, target: () => named("Rope +1"), second: { gear: [{ name: "Rope", quantity: 2 }] } },
  { name: "the same coin", tab: "Gear", label: "Gold", typed: "5", first: { coins: { gold: 5 } }, target: () => named("Gold +1"), second: { coins: { gold: 6 } } },
  { name: "Remove", tab: "Gear", label: "Gold", typed: "5", first: { coins: { gold: 5 } }, target: () => named("Remove Rope"), second: { gear: [] } },
];

test.each(CASES)("a click right after a typed number waits for it and counts from it: $name", async ({ tab: name, label, typed, first, target, second }) => {
  await open();
  if (name) await click(tab(name));
  await type(label, typed);
  await press(target());
  expect(sent()).toEqual([first]);
  await answerNext();
  expect(sent()).toEqual([first, second]);
  await answerNext();
  expect(sent()).toHaveLength(2);
  expect(stored).toEqual(withPatch(withPatch(asta, first), second));
});

test("a death roll circle right after a typed WP is filled once that is saved", async () => {
  await open({ ...asta, hp: { current: 0, max: 14 } });
  await type("WP", "5");
  await press(sheet()!.querySelector<HTMLElement>('[role="group"] button[aria-pressed]') ?? undefined);
  await answerNext();
  expect(sent()).toEqual([{ wp: { current: 5 } }, { deathRolls: { successes: 1 } }]);
});

test("Add right after two typed coins adds the name once both are saved, also when one is saved already", async () => {
  await open();
  await click(tab("Gear"));
  await type("Add item", "Lamp");
  await type("Gold", "5");
  await type("Silver", "6");
  await leave();
  await answerNext();
  await press(button("Add"));
  expect(sent()).toHaveLength(2);
  await answerNext();
  expect(sent()[2]).toEqual({ gear: [{ name: "Rope", quantity: 1 }, { name: "Lamp", quantity: 1 }] });
});

test("only the first of several clicks waits, so a double click and a held key send once", async () => {
  await open();
  await type("HP", "7");
  await press(named("HP +1"));
  await click(named("HP +1"));
  await click(named("HP −1"));
  await answerNext();
  expect(sent()).toEqual([{ hp: { current: 7 } }, { hp: { current: 8 } }]);
  await answerNext();
  expect(sent()).toHaveLength(2);
});

test("a click during a save that no typed number started is dropped, not kept", async () => {
  await open();
  await press(named("HP −1"));
  await click(named("HP −1"));
  await answerNext();
  expect(sent()).toEqual([{ hp: { current: 13 } }]);
});

test("a click waits for every typed number on its way, also when it comes after the first of them is saved", async () => {
  await open();
  await type("HP", "7");
  await type("WP", "5");
  await leave();
  await answerNext();
  await press(named("HP +1"));
  expect(sent()).toHaveLength(2);
  await answerNext();
  expect(sent()).toEqual([{ hp: { current: 7 } }, { wp: { current: 5 } }, { hp: { current: 8 } }]);
});

test("a refused number drops the waiting click, and its message stays", async () => {
  await open();
  await type("HP", "7");
  await press(named("HP −1"));
  await refuseNext();
  expect(sent()).toEqual([{ hp: { current: 7 } }]);
  expect(alertText()).toBe("Not saved: The server is busy.");
  await press(named("HP −1"));
  expect(sent()[1]).toEqual({ hp: { current: 13 } });
});

test("a refused coin drops the waiting click too", async () => {
  await open();
  await click(tab("Gear"));
  await type("Gold", "5");
  await press(named("Gold +1"));
  await refuseNext();
  expect(sent()).toEqual([{ coins: { gold: 5 } }]);
});

test("one refused number of two drops the waiting click", async () => {
  await open();
  await type("HP", "7");
  await type("WP", "5");
  await press(named("HP −1"));
  await refuseNext();
  await answerNext();
  expect(sent()).toHaveLength(2);
});

test("without an answer the click is not made, nor by an answer that comes after ten seconds", async () => {
  setSystemTime(new Date("2026-01-01T12:00:00Z"));
  await open();
  await type("HP", "7");
  await press(named("HP −1"));
  expect(sent()).toHaveLength(1);
  setSystemTime(new Date("2026-01-01T12:00:10Z"));
  await answerNext();
  expect(sent()).toEqual([{ hp: { current: 7 } }]);
});

test("another character made active meanwhile gets nothing of the waiting click, nor does the one before", async () => {
  await open();
  await type("HP", "7");
  await press(named("HP −1"));
  await act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId: brann.id }));
  stored = { ...stored, active: false };
  expect(sheet()!.querySelector("h2")!.textContent).toBe("Brann");
  await answerNext();
  expect(sent()).toEqual([{ hp: { current: 7 } }]);
  await press(named("HP −1"));
  expect(sdk.payloads.at(-1)).toEqual({ characterId: brann.id, patch: { hp: { current: 8 } }, expected: { hp: { current: 9 } } });
});

test("a sheet closed and gone takes its waiting click with it, also when it is open again before the answer", async () => {
  await open();
  await type("HP", "7");
  await press(named("HP −1"));
  await toggleSheet();
  await toggleSheet();
  await answerNext();
  expect(sent()).toEqual([{ hp: { current: 7 } }]);
});

test("a waiting click is dropped when its button has come to do the opposite", async () => {
  await open();
  await type("HP", "7");
  await press(button("Exhausted"));
  await pushChange({ conditions: { exhausted: true } });
  await answerNext();
  expect(sent()).toHaveLength(1);
});

test("a roll and a change of tab right after a typed number do not wait and are not repeated", async () => {
  await open();
  sdk.answers.roll = () => new Promise(() => {});
  await type("HP", "7");
  await press(named("Roll Sneaking (14)"));
  expect(sdk.calls.filter((name) => name === "roll")).toHaveLength(1);
  await click(named("Roll Sneaking (14)"));
  await click(tab("Gear"));
  expect(panel()!.textContent).toContain("Gold");
  await answerNext();
  expect(sdk.calls.filter((name) => name === "roll")).toHaveLength(1);
  expect(sent()).toHaveLength(1);
});

test("a waiting click is made once, not again after the next typed number", async () => {
  await open();
  await type("HP", "7");
  await press(named("HP −1"));
  await answerNext();
  await answerNext();
  await type("WP", "5");
  await leave();
  await answerNext();
  expect(sent()).toEqual([{ hp: { current: 7 } }, { hp: { current: 6 } }, { wp: { current: 5 } }]);
});

test("a click after one that waited ten seconds takes its place", async () => {
  setSystemTime(new Date("2026-01-01T12:00:00Z"));
  await open();
  await type("HP", "7");
  await press(named("HP −1"));
  setSystemTime(new Date("2026-01-01T12:00:10Z"));
  await press(button("Exhausted"));
  await answerNext();
  expect(sent()).toEqual([{ hp: { current: 7 } }, { conditions: { exhausted: true } }]);
});

test("a click on the picture in a circle waits too", async () => {
  await open({ ...asta, hp: { current: 0, max: 14 } });
  await type("WP", "5");
  const picture = sheet()!.querySelector('[role="group"] button[aria-pressed] circle')!;
  await leave();
  await act(async () => void picture.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await answerNext();
  expect(sent()).toEqual([{ wp: { current: 5 } }, { deathRolls: { successes: 1 } }]);
});

test("a waiting circle is dropped when its count has changed", async () => {
  await open({ ...asta, hp: { current: 0, max: 14 }, deathRolls: { successes: 3, failures: 0 } });
  await type("WP", "5");
  await press(sheet()!.querySelectorAll<HTMLElement>('[role="group"] button[aria-pressed]')[1]);
  await pushChange({ deathRolls: { successes: 2 } });
  await answerNext();
  expect(sent()).toEqual([{ wp: { current: 5 } }]);
});

test("a waiting Undo is dropped when its button has come to remove another entry", async () => {
  const lamp = { name: "Lamp", quantity: 1 };
  await open({ ...asta, gear: [...asta.gear, lamp] });
  await click(tab("Gear"));
  await press(named("Remove Lamp"));
  await answerNext();
  await type("Gold", "5");
  await press(named("Undo: Lamp removed"));
  await pushChange({ gear: [{ ...lamp, quantity: 9 }, ...asta.gear] });
  await answerNext();
  expect(sent()).toEqual([{ gear: asta.gear }, { coins: { gold: 5 } }]);
});

/** a name typed, then a coin, then Add while the coin is on its way */
async function addAfterCoin() {
  await open();
  await click(tab("Gear"));
  await type("Add item", "Lamp");
  await type("Gold", "5");
  await press(button("Add"));
}

test("a waiting Add is dropped when its name has changed since, and the name stays", async () => {
  await addAfterCoin();
  await type("Add item", "Lamp oil");
  await answerNext();
  expect(sent()).toEqual([{ coins: { gold: 5 } }]);
  expect(field("Add item").value).toBe("Lamp oil");
});

test("a waiting Add leaves the focus with the number typed since, and adds its name", async () => {
  await addAfterCoin();
  await type("Silver", "1");
  await answerNext();
  expect(document.activeElement === field("Silver")).toBe(true);
  expect(sent()).toEqual([{ coins: { gold: 5 } }, { gear: [...asta.gear, { name: "Lamp", quantity: 1 }] }]);
});

test("a waiting Add leaves the focus in the chat, and takes it to its field when it is still on the button", async () => {
  const chat = document.createElement("div");
  chat.tabIndex = 0;
  await addAfterCoin();
  document.body.append(chat);
  await act(async () => chat.focus());
  await answerNext();
  expect(document.activeElement === chat).toBe(true);
  held = [];
  await addAfterCoin();
  await answerNext();
  expect(document.activeElement === field("Add item")).toBe(true);
});
