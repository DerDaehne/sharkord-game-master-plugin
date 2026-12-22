import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { CharacterView, Skill } from "../../contract";
import { sampleCharacter } from "../sample-character";
import { sdk } from "../sdk-mock";
import { click, closeStage, focusedName, named, openSheet, panel, press, resetStage, sheet, tab } from "./stage";

const skill = (name: string): Skill => ({ name, attribute: "AGL", value: 10, trained: false, advancement: false });
const ability = (name: string) => ({ name, kind: "heroic" as const, wpCost: "3" });
const weapon = (name: string) => ({ name, grip: "1h" as const, range: "2", damage: "2d6", durability: 9, features: "" });
const item = (name: string) => ({ name, quantity: 2 });
const base = sampleCharacter({ active: true, armor: null, helmet: null, skills: [], abilities: [], weapons: [], gear: [] });

type List = { list: string; tabName: string; with: (names: string[]) => CharacterView; /** the button of the row that is not its arrow */ button: (name: string) => string };
const LISTS: List[] = [
  { list: "skills", tabName: "Skills", with: (names) => ({ ...base, skills: names.map(skill) }), button: (name) => `Roll ${name} (10)` },
  { list: "abilities", tabName: "Skills", with: (names) => ({ ...base, abilities: names.map(ability) }), button: (name) => `Use ${name} (3 WP)` },
  { list: "weapons", tabName: "Fight", with: (names) => ({ ...base, weapons: names.map(weapon) }), button: (name) => `${name}: Damage 2d6` },
  { list: "gear", tabName: "Gear", with: (names) => ({ ...base, gear: names.map(item) }), button: (name) => `Remove ${name}` },
];
const arrow = (name: string) => `Card: ${name}`;

beforeEach(resetStage);
afterEach(closeStage);

const pushed = (character: CharacterView) => act(async () => sdk.push({ type: "character", character, active: true }));

async function openTab(name: string, character: CharacterView) {
  await openSheet([character]);
  await click(tab(name));
}
function focusOn(name: string) {
  const target = named(name)!;
  target.focus();
  expect(focusedName()).toBe(name);
  return target;
}
/** counts the blurs of what has the focus now: React gives a focus taken during its update back, so only they tell of it */
function countBlurs() {
  const count = { blurs: 0 };
  document.activeElement!.addEventListener("blur", () => count.blurs++);
  return count;
}

test.each(LISTS)("$list: removing the entry with the focus hands it to the next one's arrow, else the one before, else the tab", async ({ tabName, with: having, button }) => {
  await openTab(tabName, having(["Ant", "Bee", "Cat"]));
  focusOn(button("Bee"));
  await pushed(having(["Ant", "Cat"]));
  const next = focusedName();
  await pushed(having(["Ant"]));
  const before = focusedName();
  await pushed(having([]));
  expect([next, before, focusedName(), document.activeElement?.getAttribute("role")]).toEqual([arrow("Cat"), arrow("Ant"), tabName, "tab"]);
});

test.each(LISTS)("$list: with an entry above removed the focus stays on the same button of the same entry", async ({ tabName, with: having, button }) => {
  await openTab(tabName, having(["Ant", "Bee", "Cat"]));
  for (const name of [button("Cat"), arrow("Cat")]) {
    await pushed(having(["Ant", "Bee", "Cat"]));
    const target = focusOn(name);
    const count = countBlurs();
    await pushed(having(["Bee", "Cat"]));
    expect([focusedName(), document.activeElement === target, count.blurs]).toEqual([name, true, 0]);
  }
});

test.each(LISTS)("$list: a focus in the chat or on another part of the sheet stays without a blur", async ({ tabName, with: having }) => {
  await openTab(tabName, having(["Ant", "Bee"]));
  const chat = document.body.appendChild(document.createElement("input"));
  for (const elsewhere of [chat, named("WP −1")!]) {
    await pushed(having(["Ant", "Bee"]));
    // It was on the row before, which must not count any more.
    named(arrow("Bee"))!.focus();
    elsewhere.focus();
    const count = countBlurs();
    await pushed(having(["Ant"]));
    expect([named(arrow("Bee")) === undefined, document.activeElement === elsewhere, count.blurs]).toEqual([true, true, 0]);
  }
});

test("a focus the user gave up before the entry went is not brought back", async () => {
  const { with: having } = LISTS[0]!;
  await openTab("Skills", having(["Ant", "Bee"]));
  await act(async () => (focusOn(arrow("Bee")), named(arrow("Bee"))!.blur()));
  await pushed(having(["Ant"]));
  expect(document.activeElement === document.body).toBe(true);
});

test("an entry removed while the window is in the background still hands its focus on", async () => {
  const { with: having } = LISTS[0]!;
  await openTab("Skills", having(["Ant", "Bee"]));
  // A window left tells of a blur, but its element keeps the focus.
  await act(async () => void focusOn(arrow("Bee")).dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  await pushed(having(["Ant"]));
  expect(focusedName()).toBe(arrow("Ant"));
});

test("the focus passes over neighbours that go at the same time, and follows an entry renamed under it", async () => {
  const { with: having, button } = LISTS[2]!;
  await openTab("Fight", having(["Ant", "Bee", "Cat", "Dog", "Eel"]));
  focusOn(button("Cat"));
  await pushed(having(["Ant", "Eel"]));
  const passed = focusedName();
  await pushed(having(["Ant", "Owl"]));
  expect([passed, focusedName()]).toEqual([arrow("Eel"), arrow("Owl")]);
});

test("an entry that joined the list after the focus came counts as a neighbour", async () => {
  const { with: having } = LISTS[0]!;
  await openTab("Skills", having(["Ant", "Dog"]));
  focusOn(arrow("Dog"));
  await pushed(having(["Ant", "Bee", "Dog"]));
  await pushed(having(["Ant", "Bee", "Eel"]));
  expect(focusedName()).toBe(arrow("Eel"));
});

test("a focus that moves to the chat just as its entry goes stays in the chat", async () => {
  const { with: having } = LISTS[0]!;
  await openTab("Skills", having(["Ant", "Bee"]));
  const chat = document.body.appendChild(document.createElement("input"));
  focusOn(arrow("Bee"));
  act(() => {
    chat.focus();
    sdk.push({ type: "character", character: having(["Ant"]), active: true });
  });
  await act(async () => {});
  expect([named(arrow("Bee")) === undefined, document.activeElement === chat]).toEqual([true, true]);
});

test("the arrow takes the focus without scrolling the sheet", async () => {
  const { with: having } = LISTS[0]!;
  await openTab("Skills", having(["Ant", "Bee"]));
  focusOn(arrow("Ant"));
  const options: unknown[] = [];
  named(arrow("Bee"))!.focus = (given) => void options.push(given);
  await pushed(having(["Bee"]));
  expect(options).toEqual([{ preventScroll: true }]);
});

test("armor taken off hands the focus to the helmet, and the last piece hands it to the first weapon", async () => {
  const armed = { ...base, armor: { name: "Leather", rating: 1 }, helmet: { name: "Open helm", rating: 2 }, weapons: [weapon("Ant")] };
  await openTab("Fight", armed);
  focusOn("Armor 1, Card: Leather");
  await pushed({ ...armed, armor: null });
  const helmet = focusedName();
  await pushed({ ...armed, armor: null, helmet: null });
  expect([helmet, focusedName()]).toEqual(["Helmet 2, Card: Open helm", arrow("Ant")]);
});

test("in the gear a removed entry's Undo row is passed over", async () => {
  const having = LISTS[3]!.with;
  await openTab("Gear", having(["Ant", "Bee", "Cat"]));
  sdk.answers["char.update"] = async () => having(["Ant", "Cat"]);
  await press(named("Remove Bee"));
  expect(focusedName()).toBe("Undo: Bee removed");
  focusOn("Remove Ant");
  await pushed(having(["Cat"]));
  expect([named("Undo: Bee removed") === undefined, focusedName()]).toEqual([false, arrow("Cat")]);
});

test("two entries of the same name are two rows, and one of them going leaves the other, also when the order changes", async () => {
  const { with: having } = LISTS[2]!;
  await openTab("Fight", having(["Ant", "Ant", "Bee"]));
  const rows = () => Array.from(panel()!.querySelectorAll("li"), (row) => row.querySelector("[data-card]")!.getAttribute("aria-label"));
  const both = rows();
  await pushed(having(["Bee", "Ant"]));
  expect([both, rows()]).toEqual([[arrow("Ant"), arrow("Ant"), arrow("Bee")], [arrow("Bee"), arrow("Ant")]]);
});

const pushButton = (name: string) => Array.from(sheet()!.querySelectorAll<HTMLButtonElement>('[role="group"] button')).find((button) => button.textContent === name);

test("a push button that goes hands the focus to the tab, whether its condition was set elsewhere or it was used", async () => {
  const character = LISTS[0]!.with(["Ant"]);
  sdk.answers.roll = async () => ({ value: 10, rolls: [15], keptIndex: 0, outcome: "failure" });
  await openTab("Skills", character);
  await click(named("Roll Ant (10)"));
  pushButton("Angry")!.focus();
  await pushed({ ...character, conditions: { ...character.conditions, angry: true } });
  const taken = [pushButton("Angry") === undefined, document.activeElement === tab("Skills")];
  sdk.answers.roll = async () => ({ value: 10, rolls: [9], keptIndex: 0, outcome: "success" });
  await press(pushButton("Scared"));
  expect([taken, pushButton("Scared") === undefined, document.activeElement === tab("Skills")]).toEqual([[true, true], true, true]);
});
