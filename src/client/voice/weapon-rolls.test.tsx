import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { CharacterView, Skill, Weapon } from "../../contract";
import { sampleCharacter } from "../sample-character";
import { resetUserData, sdk, setUserData } from "../sdk-mock";
import { back, card, click, closeStage, named, openSheet, panel, press, resetStage, sheet, tab } from "./stage";

const skill = (name: string, value: number): Skill => ({ name, attribute: "STR", value, trained: true, advancement: false });
const weapon = (name: string, damage: string, features = ""): Weapon => ({ name, grip: "1h", range: "2", damage, durability: 15, features });
const asta = sampleCharacter({
  active: true,
  damageBonus: { STR: "d4", AGL: "d6" },
  skills: [skill("Sneaking", 14), skill("Schwerter", 9), skill("Bows", 12), skill("Swords", 13)],
  weapons: [weapon("Broadsword", "2W8"), weapon("Longbow", "d12"), weapon("Light Crossbow", "2d6"), weapon("Family blade", "D8+1"), weapon("Trident", "2W6+SB")],
});
const FAILED = { value: 13, rolls: [17], keptIndex: 0, outcome: "failure" };
const HIT = { notation: "2d8+d4", terms: [], total: 11 };

/** answers a check with `check` and a damage roll with HIT */
const answerRolls = (check: object = FAILED) => (sdk.answers.roll = async (payload) => ((payload as { kind: string }).kind === "damage" ? HIT : check));

beforeEach(() => {
  resetStage();
  resetUserData();
});
afterEach(() => {
  closeStage();
  resetUserData();
});

async function openFight(character: CharacterView = asta) {
  await openSheet([character]);
  await click(tab("Fight"));
}
const blocks = () => Array.from(panel()!.querySelectorAll("li"));
/** what stands in a weapon's block after its values: the labels of the buttons and the sentences in their place */
const rollLine = (index: number) => Array.from(blocks()[index]!.querySelector("div > div:last-child > div:last-child")!.children, (part) => `${part.tagName === "BUTTON" ? "button " : ""}${part.textContent}`);
const rolls = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "roll");
const status = () => sheet()!.querySelector('[role="status"]')!.textContent;
const choice = (name = "Family blade: Skill") => sheet()!.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`);
const pick = (key: string) =>
  act(async () => {
    const select = choice()!;
    select.value = key;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });

test("each weapon's buttons say the skill with its value and the whole notation with the bonus, and what cannot be rolled says why", async () => {
  await openFight();
  expect(blocks().map((_, index) => rollLine(index))).toEqual([
    ["button Attack · Swords 13", "button Damage 2d8 + d4"],
    ["button Attack · Bows 12", "button Damage d12 + d6"],
    ["Crossbows not on the sheet", "button Damage 2d6"],
    ["button Damage d8 + 1"],
    ["Spears not on the sheet", "Damage not readable as a roll"],
  ]);
  expect(blocks()[4]!.textContent).toContain("Damage\u00a02W6+SB · Range");
  expect(named("Broadsword: Attack · Swords 13")?.textContent).toBe("Attack · Swords 13");
});

test("in German the buttons, the sentences and the result use W for a die", async () => {
  answerRolls();
  await openFight({ ...asta, weapons: [...asta.weapons, weapon("Schild", "W8")], skills: asta.skills.slice(0, 1) });
  act(() => setUserData({ language: "de" }));
  expect([0, 4, 5].map(rollLine)).toEqual([
    ["Fertigkeit Schwerter fehlt im Bogen", "button Schaden 2W8 + W4"],
    ["Fertigkeit Speere fehlt im Bogen", "Schaden nicht als Wurf lesbar"],
    ["Nahkampffertigkeit auf STÄ fehlt im Bogen", "button Schaden W8 + W4"],
  ]);
  expect(blocks()[3]!.textContent).toContain("Keine Waffenfertigkeit im Bogen");

  await click(named("Broadsword: Schaden 2W8 + W4"));
  expect(status()).toBe("Schaden Broadsword: 11 (2W8 + W4)");
});

test("Attack sends the best fitting skill's index in the whole list and the chosen mode, and shows the result and the offer to push of any skill roll", async () => {
  answerRolls();
  await openFight();
  await click(Array.from(sheet()!.querySelectorAll<HTMLElement>('[role="radio"]')).find((option) => option.textContent === "Boon"));
  await click(named("Broadsword: Attack · Swords 13"));
  await click(named("Longbow: Attack · Bows 12"));
  expect(rolls()).toEqual([
    { kind: "skill", skillIndex: 3, mode: "boon" },
    { kind: "skill", skillIndex: 2 },
  ]);
  expect([status(), sheet()!.textContent!.includes("Push the roll and take a condition:")]).toEqual(["Rolled Bows (13): 17 · Failure", true]);
});

test("Damage sends only the weapon's place and name, shows the answer, ends an offer to push and keeps the choice of the next roll", async () => {
  answerRolls();
  await openFight();
  await click(named("Broadsword: Attack · Swords 13"));
  await click(Array.from(sheet()!.querySelectorAll<HTMLElement>('[role="radio"]')).find((option) => option.textContent === "Bane"));
  await click(named("Broadsword: Damage 2d8 + d4"));
  expect(rolls().slice(1)).toEqual([{ kind: "damage", weaponIndex: 0, weaponName: "Broadsword" }]);
  expect([status(), sheet()!.textContent!.includes("Push the roll")]).toEqual(["Damage Broadsword: 11 (2d8 + d4)", false]);
  expect(panel()!.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("Bane");
});

test.each([
  ["damage", "Broadsword: Damage 2d8 + d4"],
  ["skill", "Longbow: Attack · Bows 12"],
])("a refused %s roll says why and leaves the offer to push, which still pushes; the next result ends it", async (_kind, button) => {
  answerRolls();
  await openFight();
  await click(named("Broadsword: Attack · Swords 13"));
  sdk.answers.roll = () => Promise.reject(new Error("ROLL_NO_WRITE: Not here."));
  await click(named(button));
  const offered = () => sheet()!.textContent!.includes("Push the roll and take a condition:");
  expect([offered(), status(), sheet()!.querySelector('[role="alert"]')?.textContent]).toEqual([true, "", "Not rolled: ROLL_NO_WRITE: Not here."]);

  answerRolls({ ...FAILED, outcome: "success" });
  await click(Array.from(sheet()!.querySelectorAll<HTMLElement>('[role="group"] button')).find((option) => option.textContent === "Angry"));
  expect([rolls().at(-1), offered()]).toEqual([{ kind: "push", condition: "angry" }, false]);
});

test("an offer the server no longer knows does not come back with the next refused roll", async () => {
  answerRolls();
  await openFight();
  await click(named("Broadsword: Attack · Swords 13"));
  for (const [message, button] of [
    ["ROLL_NO_PUSH: There is no failed roll to push. Roll a skill first.", "Angry"],
    ["ROLL_NO_WRITE: Not here.", "Damage 2d8 + d4"],
  ]) {
    sdk.answers.roll = () => Promise.reject(new Error(message));
    await click(Array.from(sheet()!.querySelectorAll<HTMLElement>('[role="group"] button, li button')).find((option) => option.textContent === button));
    expect([sheet()!.querySelector('[role="alert"]')?.textContent, sheet()!.textContent!.includes("Push the roll")]).toEqual([`Not rolled: ${message}`, false]);
  }
});

test("a weapon's roll buttons stand below its text and arrow, in a full-width line of their own", async () => {
  await openFight();
  const [text, arrow, line] = Array.from(blocks()[0]!.children) as HTMLElement[];
  expect([blocks()[0]!.style.flexWrap, text!.querySelectorAll("button").length, arrow!.getAttribute("aria-label"), line!.style.flex, line!.querySelectorAll("button").length]).toEqual(["wrap", 0, "Card: Broadsword", "1 0 100%", 2]);
});

test("the damage of a weapon without a name is said for an unnamed entry", async () => {
  answerRolls();
  await openFight({ ...asta, weapons: [weapon(" ", "2d8")] });
  await click(named("Unnamed entry: Damage 2d8"));
  expect(status()).toBe("Damage Unnamed entry: 11 (2d8 + d4)");
});

test("a refused damage roll says why and shows no result", async () => {
  sdk.answers.roll = () => Promise.reject(new Error("ROLL_NO_WEAPON: Gone."));
  await openFight();
  await click(named("Broadsword: Damage 2d8 + d4"));
  expect([status(), sheet()!.querySelector('[role="alert"]')?.textContent]).toEqual(["", "Not rolled: ROLL_NO_WEAPON: Gone."]);
});

test("a weapon the catalog does not know gets its attack and its bonus from the picked skill, which outlasts closing and reloading, per weapon and character", async () => {
  answerRolls();
  await openFight();
  expect(Array.from(choice()!.options, (option) => [option.value, option.textContent])).toEqual([
    ["", "Pick one to attack"],
    ["bows", "Bows 12"],
    ["swords", "Swords 13"],
  ]);
  expect(panel()!.querySelectorAll("select").length).toBe(1);

  await pick("bows");
  // written out: a user's choice is stored under this key
  expect(localStorage.getItem(`game-master:weapon-skill:${asta.id}:family blade`)).toBe("bows");
  const picked = ["button Attack · Bows 12", "button Damage d8 + 1 + d6"];
  expect([choice()!.value, rollLine(3)]).toEqual(["bows", picked]);
  expect(Array.from(choice()!.options, (option) => option.value)).toEqual(["bows", "swords"]);
  await click(named("Family blade: Damage d8 + 1 + d6"));
  expect(rolls()).toEqual([{ kind: "damage", weaponIndex: 3, weaponName: "Family blade", skillIndex: 2 }]);

  await openFight();
  expect([choice()!.value, rollLine(3)]).toEqual(["bows", picked]);
  // the choice goes by the skill, so it follows it to another place on the sheet
  await openFight({ ...asta, skills: asta.skills.toReversed() });
  await click(named("Family blade: Attack · Bows 12"));
  expect(rolls().at(-1)).toEqual({ kind: "skill", skillIndex: 1 });

  await openFight({ ...asta, weapons: [weapon("Other blade", "d8")] });
  expect(rollLine(0)).toEqual(["button Damage d8"]);
  await openFight({ ...asta, id: "7:00000000-0000-4000-8000-000000000009" });
  expect(rollLine(3)).toEqual(["button Damage d8 + 1"]);
});

test("a picked skill that left the sheet counts as none until another is picked", async () => {
  await openFight();
  await pick("bows");
  await openFight({ ...asta, skills: asta.skills.filter(({ name }) => name !== "Bows") });
  expect([choice()!.value, rollLine(3)]).toEqual(["", ["button Damage d8 + 1"]]);
});

test("where the browser refuses its storage the picked skill holds while the sheet is open, over the weapon's card too", async () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => { throw new Error("SecurityError"); } });
  try {
    await openFight();
    await pick("bows");
    await click(named("Card: Family blade"));
    expect(card()!.textContent).toContain("Attack · Bows 12");
    await click(back());
    expect(rollLine(3)).toEqual(["button Attack · Bows 12", "button Damage d8 + 1 + d6"]);
  } finally {
    Object.defineProperty(globalThis, "localStorage", real);
  }
});

test("without an open channel both buttons are dimmed, marked disabled, point to the channel line and send nothing", async () => {
  sdk.selectedChannelId = undefined;
  await openFight();
  for (const name of ["Broadsword: Attack · Swords 13", "Broadsword: Damage 2d8 + d4"]) {
    const button = named(name)!;
    await click(button);
    const line = document.getElementById(button.getAttribute("aria-describedby")!)?.textContent;
    expect([button.getAttribute("aria-disabled"), button.style.opacity, button.disabled, line]).toEqual(["true", "0.5", false, "No channel is open: open a text channel to roll."]);
  }
  expect(rolls()).toEqual([]);
});

test("while a roll is on its way every roll button is marked disabled, not dimmed, keeps the focus and sends nothing", async () => {
  let answer = (_result: unknown) => {};
  sdk.answers.roll = () => new Promise((resolve) => (answer = resolve));
  await openFight();
  const damage = named("Broadsword: Damage 2d8 + d4")!;
  await press(damage);
  await press(named("Broadsword: Attack · Swords 13"));
  await press(damage);
  expect([rolls().length, damage.getAttribute("aria-disabled"), damage.style.opacity, document.activeElement === damage]).toEqual([1, "true", "", true]);
  await act(async () => answer(HIT));
  expect([damage.hasAttribute("aria-disabled"), status()]).toEqual([false, "Damage Broadsword: 11 (2d8 + d4)"]);
});

test("the weapon's card has the same choice and the same two buttons, which send what the row's send", async () => {
  answerRolls();
  await openFight();
  await click(named("Card: Broadsword"));
  await click(named("Broadsword: Attack · Swords 13"));
  await click(named("Broadsword: Damage 2d8 + d4"));
  expect(rolls()).toEqual([
    { kind: "skill", skillIndex: 3 },
    { kind: "damage", weaponIndex: 0, weaponName: "Broadsword" },
  ]);
  expect([card() !== undefined, status()]).toEqual([true, "Damage Broadsword: 11 (2d8 + d4)"]);

  await click(back());
  await click(named("Card: Family blade"));
  await pick("swords");
  expect(named("Family blade: Damage d8 + 1 + d4")).toBeDefined();
  await click(back());
  expect(rollLine(3)).toEqual(["button Attack · Swords 13", "button Damage d8 + 1 + d4"]);
});

test("a held key presses each button that rolls once, in the rows, on the cards and for the rests; −1 and +1 go on repeating", async () => {
  /** whether a press of Enter on the button starting with this text would click it, the first one and a repeated one */
  const presses = (start: string) =>
    [false, true].map((repeat) => {
      const button = Array.from(sheet()!.querySelectorAll("button")).find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent)!.startsWith(start))!;
      return button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true }));
    });
  const ONCE = [true, false];
  await openFight();
  expect([presses("Broadsword: Attack"), presses("Broadsword: Damage"), presses("HP +1")]).toEqual([ONCE, ONCE, [true, true]]);
  await click(sheet()!.querySelector<HTMLElement>('[data-card="rest-0"]')!);
  expect(["Round rest", "Stretch rest", "Shift rest"].map(presses)).toEqual([ONCE, ONCE, ONCE]);
  await click(tab("Skills"));
  expect(presses("Roll Swords (13)")).toEqual(ONCE);
  await click(named("Card: Swords"));
  expect(presses("Roll Swords (13)")).toEqual(ONCE);
});

test("every select has an opaque background, which Chromium also paints its list in", async () => {
  await openFight({ ...asta, conditions: { ...asta.conditions, scared: true, dazed: true } });
  const backgrounds = () => Array.from(sheet()!.querySelectorAll("select"), (select) => select.style.backgroundColor);
  const inFight = backgrounds();
  await click(sheet()!.querySelector<HTMLElement>('[data-card="rest-0"]')!);
  const OPAQUE = "var(--background)";
  // The character and the own weapon's skill, then the character and the condition to heal.
  expect([inFight, backgrounds()]).toEqual([[OPAQUE, OPAQUE], [OPAQUE, OPAQUE]]);
});
