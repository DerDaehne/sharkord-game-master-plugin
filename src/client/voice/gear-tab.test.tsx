import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { CharacterPatch, CharacterView } from "../../contract";
import { en } from "../../texts/en";
import { withPatch } from "../character-list";
import { sampleCharacter } from "../sample-character";
import { sdk } from "../sdk-mock";
import { back, click, closeStage, focusedName, named, openSheet, panel, press, pressEscape, pressKey, resetStage, sheet, tab } from "./stage";

const ROPE = { name: "Rope", quantity: 2 };
const TORCH = { name: "Torch", quantity: 1 };
const LAMP = { name: "Lamp", quantity: 999 };
const asta = sampleCharacter({ active: true, gear: [ROPE, TORCH, LAMP] });
const CHANGED = `CHAR_CHANGED: ${en.server.characters.changed}`;

/** what the server holds; a test changes it as the game master would */
let stored: CharacterView;

beforeEach(resetStage);
afterEach(closeStage);

const names = (gear: CharacterView["gear"]) => gear.map(({ name, quantity }) => `${name} ${quantity}`).join(", ");
const same = (part: unknown, whole: unknown) => JSON.stringify(part) === JSON.stringify(whole);

/** answers as the server does: over the expected values only, each change stored */
function serve(character: CharacterView) {
  stored = character;
  sdk.answers["char.get"] = async () => stored;
  sdk.answers["char.update"] = async (payload) => {
    const { patch, expected = {} } = payload as { patch: CharacterPatch; expected?: CharacterPatch };
    if (!same(withPatch(stored, expected), stored)) throw new Error(CHANGED);
    return (stored = withPatch(stored, patch));
  };
}
const updates = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "char.update").map((payload) => {
  const { patch, expected } = payload as { patch: CharacterPatch; expected?: CharacterPatch };
  return { patch, expected };
});
const pushCharacter = (character: CharacterView) => act(async () => sdk.push({ type: "character", character, active: true }));

async function openGear(character: CharacterView = asta) {
  serve(character);
  await openSheet([character]);
  await click(tab("Gear"));
}

const items = () => panel()!.querySelectorAll("section")[1]!;
const rows = () => Array.from(items().querySelectorAll("li"));
const isHidden = (element: Element | null) => element?.closest<HTMLElement>('[style*="visibility: hidden"]') != null;
/** what a user sees of each row's name part and quantity */
const shownRows = () =>
  rows().map((row) =>
    Array.from(row.querySelectorAll("span"))
      .filter((span) => span.children.length === 0 && span.textContent !== "" && !isHidden(span))
      .map((span) => span.textContent)
      .join(" "),
  );
const alertText = () => sheet()!.querySelector('[role="alert"]')?.textContent;
const said = () => panel()!.querySelector(':scope > [aria-live="polite"]')!.textContent;
const field = (label: string) => {
  const found = Array.from(panel()!.querySelectorAll("label")).find((candidate) => candidate.textContent === label);
  return document.getElementById(found!.htmlFor) as HTMLInputElement;
};
const addField = () => field("Add item");
function typeInto(input: HTMLInputElement, value: string) {
  input.focus();
  return act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const submit = () => act(async () => void addField().form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const add = async (name: string) => {
  await typeInto(addField(), name);
  await submit();
};

test("Gear shows the coins and each entry with its quantity, and nothing of the next roll", async () => {
  await openGear();
  expect(Array.from(panel()!.querySelectorAll("h2"), (heading) => heading.textContent)).toEqual(["Coins", "Items"]);
  expect(["Gold", "Silver", "Copper"].map((coin) => field(coin).value)).toEqual(["2", "37", "115"]);
  expect(shownRows()).toEqual(["Rope 2", "Torch 1", "Lamp 999"]);
  expect([panel()!.querySelector(`[role="radiogroup"]`) === null, panel()!.textContent!.includes("Rolls go to")]).toEqual([true, false]);
});

test("−1 and +1 send the list with that one quantity changed, over the list shown, and say the new quantity", async () => {
  await openGear();
  await click(named("Rope +1"));
  const more = said();
  await click(named("Rope −1"));
  const [first, second] = [[{ ...ROPE, quantity: 3 }, TORCH, LAMP], [ROPE, TORCH, LAMP]];
  expect(updates()).toStrictEqual([
    { patch: { gear: first }, expected: { gear: second } },
    { patch: { gear: second }, expected: { gear: first } },
  ]);
  expect([more, said(), shownRows()[0]]).toEqual(["Rope: 3", "Rope: 2", "Rope 2"]);
});

test("at quantity 1 the −1 and at 999 the +1 is locked and sends nothing", async () => {
  await openGear();
  await click(named("Torch −1"));
  await click(named("Lamp +1"));
  expect([updates(), ["Torch −1", "Torch +1", "Lamp −1", "Lamp +1"].map((name) => named(name)!.getAttribute("aria-disabled"))]).toEqual([[], ["true", null, null, "true"]]);
});

test("a removed entry leaves its row in place with Undo where Remove was, keeps the focus there, and comes back to its place", async () => {
  await openGear();
  const before = rows();
  await press(named("Remove Torch"));
  const gone = [shownRows(), focusedName(), said(), rows().every((row, index) => row === before[index])];
  await press(named("Undo: Torch removed"));
  expect(gone).toEqual([["Rope 2", "Torch removed", "Lamp 999"], "Undo: Torch removed", "Torch removed", true]);
  expect([shownRows(), focusedName(), said(), names(stored.gear)]).toEqual([["Rope 2", "Torch 1", "Lamp 999"], "Remove Torch", "Torch: 1", "Rope 2, Torch 1, Lamp 999"]);
  expect(updates().map(({ expected }) => names(expected!.gear!))).toEqual(["Rope 2, Torch 1, Lamp 999", "Rope 2, Lamp 999"]);
});

test("the row of a removed entry stands from the moment its push arrives, before the answer", async () => {
  await openGear();
  let answer = () => {};
  sdk.answers["char.update"] = () => new Promise((resolve) => (answer = () => resolve({ ...asta, gear: [TORCH, LAMP] })));
  await click(named("Remove Rope"));
  const waiting = shownRows();
  await pushCharacter({ ...asta, gear: [TORCH, LAMP] });
  const pushed = shownRows();
  await act(async () => answer());
  expect([waiting, pushed, shownRows()]).toEqual([["Rope 2", "Torch 1", "Lamp 999"], ["Rope removed", "Torch 1", "Lamp 999"], ["Rope removed", "Torch 1", "Lamp 999"]]);
});

test("the second click of a double click does not take the removal back", async () => {
  await openGear();
  await click(named("Remove Torch"));
  await act(async () => void named("Undo: Torch removed")!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 })));
  expect(shownRows()[1]).toBe("Torch removed");
});

test("a held Enter presses Remove once and does not take the removal back", async () => {
  await openGear();
  const enter = (name: string, repeat: boolean) => named(name)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true }));
  const first = enter("Remove Torch", false);
  await click(named("Remove Torch"));
  expect([first, enter("Undo: Torch removed", true), enter("Undo: Torch removed", false)]).toEqual([true, false, true]);
});

test("a double click in a number field selects the whole number, in the coins and the pools", async () => {
  await openGear();
  const pool = sheet()!.querySelector<HTMLInputElement>('input[type="number"]')!;
  const selected = [pool, field("Gold")].map((input) => {
    let count = 0;
    input.select = () => void count++;
    act(() => void input.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    return count;
  });
  expect(selected).toEqual([1, 1]);
});

test("a removed entry waits for its Undo while a card is open, and is let go with a change of tab", async () => {
  await openGear();
  await click(named("Remove Rope"));
  await press(named("Card: Torch"));
  await press(back());
  const afterCard = shownRows();
  await click(tab("Gear"));
  const sameTab = shownRows();
  await click(tab("Skills"));
  await click(tab("Gear"));
  expect([afterCard, sameTab, shownRows()]).toEqual([["Rope removed", "Torch 1", "Lamp 999"], ["Rope removed", "Torch 1", "Lamp 999"], ["Torch 1", "Lamp 999"]]);
});

test("a new name is added once at the end, one held already counts up in any spelling, and the field is empty with the focus", async () => {
  await openGear();
  await add(" Beer mug ");
  const afterNew = [names(stored.gear), addField().value, document.activeElement === addField(), said()];
  await add("  rOPE");
  expect(afterNew).toEqual(["Rope 2, Torch 1, Lamp 999, Beer mug 1", "", true, "Beer mug: 1"]);
  expect([names(stored.gear), addField().value, said()]).toEqual(["Rope 3, Torch 1, Lamp 999, Beer mug 1", "", "Rope: 3"]);
  expect(names(updates()[1]!.expected!.gear!)).toBe("Rope 2, Torch 1, Lamp 999, Beer mug 1");
});

test("an empty name sends nothing", async () => {
  await openGear();
  await submit();
  await add("   ");
  expect(updates()).toEqual([]);
});

test("a refused entry shows the server's reason, and its name stays in the field", async () => {
  await openGear();
  sdk.answers["char.update"] = async () => {
    throw new Error(`gear: ${en.server.fields.atMostEntries(50)}`);
  };
  await add("Beer mug");
  expect([alertText(), addField().value, shownRows().length]).toEqual([`Not saved: Gear: ${en.server.fields.atMostEntries(50)}`, "Beer mug", 3]);
});

test("a refused quantity names the gear, though its entry is there", async () => {
  await openGear();
  sdk.answers["char.update"] = async () => {
    throw new Error(`gear[0].quantity: ${en.server.fields.wholeNumberFrom(1, 999)}`);
  };
  await press(named("Rope +1"));
  expect(alertText()).toBe(`Not saved: Gear: ${en.server.fields.wholeNumberFrom(1, 999)}`);
});

test("what is typed while an entry is being added stays in the field", async () => {
  await openGear();
  let answer = () => {};
  sdk.answers["char.update"] = () => new Promise((resolve) => (answer = () => resolve(asta)));
  await add("Beer mug");
  await typeInto(addField(), "Chalk");
  // One change at a time: this one is not sent, and not lost.
  await submit();
  await act(async () => answer());
  expect([updates().length, addField().value]).toEqual([1, "Chalk"]);
});

test("Escape takes a typed name back and leaves the sheet open; the next one closes it", async () => {
  await openGear();
  await typeInto(addField(), "Beer");
  const held = await pressEscape();
  await pressKey(addField(), "Escape");
  expect([held, addField().value, await pressEscape()]).toEqual([true, "", false]);
});

test("the names offered are the catalog's in the reader's language, those already carried too", async () => {
  await openGear();
  const offered = Array.from(addField().list!.querySelectorAll("option"), (option) => option.value);
  expect([offered.includes("Backpack"), offered.some((name) => name.startsWith("Torch")), offered.includes("Rucksack")]).toEqual([true, true, false]);
});

test("a step on one coin sends that coin alone, over its own value", async () => {
  await openGear();
  await click(named("Silver −1"));
  await click(named("Gold +1"));
  expect(updates()).toStrictEqual([
    { patch: { coins: { silver: 36 } }, expected: { coins: { silver: 37 } } },
    { patch: { coins: { gold: 3 } }, expected: { coins: { gold: 2 } } },
  ]);
  expect(said()).toBe("Gold: 3");
});

test("at 0 and at 99999 the coin's step is locked and sends nothing", async () => {
  await openGear({ ...asta, coins: { gold: 0, silver: 99_999, copper: 5 } });
  await click(named("Gold −1"));
  await click(named("Silver +1"));
  expect(updates()).toEqual([]);
});

test("a typed coin value is set by Enter or by leaving the field, held to 0 and 99999, and taken back by Escape", async () => {
  await openGear();
  await typeInto(field("Gold"), "250000");
  await pressKey(field("Gold"), "Enter");
  await typeInto(field("Copper"), "-4");
  await act(async () => field("Copper").blur());
  await typeInto(field("Silver"), "8");
  const held = await pressEscape();
  await pressKey(field("Silver"), "Escape");
  await act(async () => field("Silver").blur());
  expect(updates()).toStrictEqual([
    { patch: { coins: { gold: 99_999 } }, expected: { coins: { gold: 2 } } },
    { patch: { coins: { copper: 0 } }, expected: { coins: { copper: 115 } } },
  ]);
  expect([held, field("Silver").value]).toEqual([true, "37"]);
});

test("a change that came first is told in one line, the new list shows, and nothing of it is overwritten", async () => {
  await openGear();
  // The push never arrives, as after a lost connection.
  stored = { ...asta, gear: [ROPE, TORCH, LAMP, { name: "Magic ring", quantity: 1 }] };
  await click(named("Remove Rope"));
  expect([alertText(), shownRows(), names(stored.gear)]).toEqual([
    "Not saved: Gear changed in the meantime – please try again.",
    ["Rope 2", "Torch 1", "Lamp 999", "Magic ring 1"],
    "Rope 2, Torch 1, Lamp 999, Magic ring 1",
  ]);
  await click(named("Remove Rope"));
  expect([alertText(), names(stored.gear)]).toEqual([undefined, "Torch 1, Lamp 999, Magic ring 1"]);
});

test("coins changed by another while a value is typed are not overwritten by it", async () => {
  await openGear();
  await typeInto(field("Gold"), "1");
  stored = { ...asta, coins: { ...asta.coins, gold: 52 } };
  await pushCharacter(stored);
  await pressKey(field("Gold"), "Enter");
  expect([alertText(), field("Gold").value, stored.coins.gold]).toEqual(["Not saved: Coins changed in the meantime – please try again.", "52", 52]);
});

test("a coin value typed on after a push still counts from where the typing began", async () => {
  await openGear();
  await typeInto(field("Gold"), "1");
  stored = { ...asta, coins: { ...asta.coins, gold: 52 } };
  await pushCharacter(stored);
  await typeInto(field("Gold"), "10");
  await pressKey(field("Gold"), "Enter");
  expect(stored.coins.gold).toBe(52);
});

test("while a change is on its way the buttons are locked and a second click sends nothing", async () => {
  await openGear();
  sdk.answers["char.update"] = () => new Promise(() => {});
  await click(named("Rope +1"));
  for (const name of ["Rope +1", "Remove Torch", "Gold +1"]) await click(named(name));
  expect([updates().length, named("Rope +1")!.getAttribute("aria-disabled"), named("Remove Torch")!.getAttribute("aria-disabled")]).toEqual([1, "true", "true"]);
});

test("without any gear it says so", async () => {
  await openGear({ ...asta, gear: [] });
  expect([rows().length, items().textContent!.includes("Nothing in your gear yet.")]).toEqual([0, true]);
});
