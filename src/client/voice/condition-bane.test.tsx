import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { CharacterView, ConditionKey, Skill } from "../../contract";
import type { CheckResult } from "../../dice/check";
import { sampleCharacter } from "../sample-character";
import { resetUserData, sdk, setUserData } from "../sdk-mock";
import { englishIn, shownTexts } from "../text-sweep";
import { back, card, click, closeStage, focusedName, named, openSheet, panel, press, resetStage, sheet, tab } from "./stage";

const skill = (name: string, attribute: Skill["attribute"], value: number, advancement = false): Skill => ({ name, attribute, value, trained: true, advancement });
/** Dazed, with a skill and a bow on AGL and a skill and a sword on STR */
const asta = sampleCharacter({
  active: true,
  skills: [skill("Sneaking", "AGL", 14), skill("Swimming", "STR", 9), skill("Bows", "AGL", 12), skill("Swords", "STR", 13)],
  weapons: [
    { name: "Longbow", grip: "2h", range: "100", damage: "d12", durability: 6, features: "" },
    { name: "Broadsword", grip: "1h", range: "2", damage: "2d8", durability: 15, features: "" },
  ],
});
const NONE = { exhausted: false, sickly: false, dazed: false, angry: false, scared: false, disheartened: false };
const having = (...conditions: ConditionKey[]): CharacterView["conditions"] => ({ ...NONE, ...Object.fromEntries(conditions.map((key) => [key, true])) });
const dying = (...conditions: ConditionKey[]): CharacterView => ({ ...asta, conditions: having(...conditions), hp: { current: 0, max: 14 } });
const pushed = (character: CharacterView) => act(() => sdk.push({ type: "character", character, active: true }));

beforeEach(() => {
  resetStage();
  resetUserData();
});
afterEach(() => {
  closeStage();
  resetUserData();
});

/** what the button's description reads, part by part; a part that points nowhere is null */
const description = (name: string) =>
  named(name)!
    .getAttribute("aria-describedby")!
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? null);
const LINE = "Rolls go to: #General";
const DEATH_ROLL = "Roll death roll (CON 14)";
const rolls = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "roll");

test("a skill of the active condition's attribute says the bane in its row and its description and keeps its name, one of another attribute does not", async () => {
  await openSheet([asta]);
  expect(description("Roll Sneaking (14)")).toEqual([LINE, "bane from Dazed"]);
  expect(named("Roll Sneaking (14)")!.textContent).toBe("Sneakingbane from Dazed14");
  expect(description("Roll Swimming (9)")).toEqual([LINE]);
  expect(named("Roll Swimming (9)")!.textContent).toBe("Swimming9");
});

test("the bane follows a push: gone with the condition, on the other skill with its own", async () => {
  await openSheet([asta]);
  pushed({ ...asta, conditions: having("exhausted") });
  expect([description("Roll Sneaking (14)"), description("Roll Swimming (9)")]).toEqual([[LINE], [LINE, "bane from Exhausted"]]);
  pushed({ ...asta, conditions: NONE });
  expect(panel()!.textContent!.includes("bane from")).toBe(false);
});

test("a marked skill with a bane is described by the channel, the mark and the bane in this order, and shows the bane before mark and value", async () => {
  await openSheet([{ ...asta, skills: [skill("Sneaking", "AGL", 14, true)] }]);
  expect(description("Roll Sneaking (14)")).toEqual([LINE, "marked for advancement", "bane from Dazed"]);
  expect(named("Roll Sneaking (14)")!.lastElementChild!.textContent).toBe("bane from Dazed◆marked for advancement14");
});

test("the bane has two lines in its row's height and at least 88 px of the room the skill's name leaves", async () => {
  await openSheet([asta]);
  const end = named("Roll Sneaking (14)")!.lastElementChild as HTMLElement;
  const { lineHeight, minWidth, whiteSpace } = (end.firstElementChild as HTMLElement).style;
  expect([lineHeight, minWidth, whiteSpace, end.style.flexGrow, Number.parseFloat(end.style.flexBasis)]).toEqual(["14px", "88px", "normal", "1", 0]);
});

test("the death roll says the bane from Sickly only, in the tabs Skills and Fight, and not once it is decided", async () => {
  await openSheet([dying("sickly", "dazed")]);
  expect(description(DEATH_ROLL)).toEqual([LINE, "bane from Sickly"]);
  await click(tab("Fight"));
  expect([description(DEATH_ROLL), named(DEATH_ROLL)!.textContent]).toEqual([[LINE, "bane from Sickly"], "Death rollbane from SicklyCON 14"]);
  pushed(dying("dazed"));
  expect([description(DEATH_ROLL), named(DEATH_ROLL)!.textContent]).toEqual([[LINE], "Death rollCON 14"]);
  pushed({ ...dying("sickly"), deathRolls: { successes: 3, failures: 0 } });
  expect(description("Roll death roll (decided)")).toEqual([LINE]);
});

test("an attack says the bane of the skill it rolls, in its row and on the weapon's card, and damage never does", async () => {
  await openSheet([asta]);
  await click(tab("Fight"));
  expect(description("Longbow: Attack · Bows 12")).toEqual([LINE, "bane from Dazed"]);
  expect(named("Longbow: Attack · Bows 12")!.textContent).toBe("Attack · Bows 12bane from Dazed");
  expect(description("Broadsword: Attack · Swords 13")).toEqual([LINE]);
  expect([description("Longbow: Damage d12 + d4"), named("Longbow: Damage d12 + d4")!.textContent]).toEqual([[LINE], "Damage d12 + d4"]);

  await press(named("Card: Longbow"));
  expect(card()!.textContent!.split("bane from Dazed").length).toBe(2);
  expect(description("Longbow: Attack · Bows 12")).toEqual([LINE, "bane from Dazed"]);
  await click(back());
  pushed({ ...asta, conditions: having("exhausted") });
  expect([description("Longbow: Attack · Bows 12"), description("Broadsword: Attack · Swords 13")]).toEqual([[LINE], [LINE, "bane from Exhausted"]]);
});

test("the attack button is as wide and as high with a bane as without", async () => {
  await openSheet([asta]);
  await click(tab("Fight"));
  const sizes = (name: string) => (({ minWidth, minHeight, height }) => [minWidth, minHeight, height])(named(name)!.style);
  expect([sizes("Longbow: Attack · Bows 12"), sizes("Broadsword: Attack · Swords 13")]).toEqual([
    ["162px", "34px", "auto"],
    ["162px", "34px", "auto"],
  ]);
  // Label, bane, padding and border fill the 34 px, so the bane adds no height.
  const attack = named("Longbow: Attack · Bows 12")!;
  const hint = attack.lastElementChild as HTMLElement;
  expect([attack.style.lineHeight, hint.style.lineHeight, attack.style.padding, hint.style.margin]).toEqual(["16px", "14px", "1px 8px", "0px -4px"]);
});

test("an own weapon's attack says the bane of the skill picked for it, in its row and on its card, and follows that skill's attribute", async () => {
  const own = { ...asta, skills: [skill("Swords", "CHA", 9)], weapons: [{ ...asta.weapons[0]!, name: "Family blade" }], conditions: having("exhausted", "disheartened") };
  localStorage.setItem(`game-master:weapon-skill:${own.id}:family blade`, "swords");
  await openSheet([own]);
  await click(tab("Fight"));
  const ATTACK = "Family blade: Attack · Swords 9";
  expect(description(ATTACK)).toEqual([LINE, "bane from Disheartened"]);
  await press(named("Card: Family blade"));
  expect(description(ATTACK)).toEqual([LINE, "bane from Disheartened"]);
  pushed({ ...own, skills: [skill("Swords", "WIL", 9)] });
  expect(description(ATTACK)).toEqual([LINE]);
});

test("the skill's card says the bane beside its roll, which keeps its name and the focus while the condition goes", async () => {
  await openSheet([asta]);
  await press(named("Card: Sneaking"));
  const roll = () => Array.from(card()!.querySelectorAll("button")).find((button) => button.textContent === "Roll Sneaking (14)")!;
  const described = () => roll().getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)?.textContent);
  expect([described(), roll().parentElement!.textContent]).toEqual([[LINE, "bane from Dazed"], "Roll Sneaking (14)bane from Dazed"]);
  // Below the button where a long name leaves no room, instead of out of the sheet.
  expect(roll().parentElement!.style.flexWrap).toBe("wrap");
  roll().focus();
  pushed({ ...asta, conditions: NONE });
  expect([described(), roll().parentElement!.textContent, focusedName()]).toEqual([[LINE], "Roll Sneaking (14)", "Roll Sneaking (14)"]);
});

test("the sheet sends neither the bane nor its reason: without a choice the roll has no mode", async () => {
  await openSheet([dying("sickly", "dazed")]);
  sdk.answers.roll = async () => ({ value: 14, mode: "bane", rolls: [3, 9], keptIndex: 1, outcome: "success" });
  await click(named("Roll Sneaking (14)"));
  await click(named(DEATH_ROLL));
  expect(rolls()).toStrictEqual([{ kind: "skill", skillIndex: 0 }, { kind: "deathRoll" }]);
});

test("the result of a roll of three dice shows the one that was kept", async () => {
  const result: CheckResult = { value: 14, mode: "bane", rolls: [3, 7, 15], keptIndex: 2, outcome: "failure" };
  sdk.answers.roll = async () => result;
  await openSheet([asta]);
  await click(named("Roll Sneaking (14)"));
  expect(sheet()!.querySelector('[role="status"]')!.textContent).toBe("Rolled Sneaking (14): 15 · Failure");
});

test("in German the banes read German in every place, and no English text", async () => {
  await openSheet([dying("sickly", "dazed")]);
  act(() => setUserData({ language: "de" }));
  const banes = () => Array.from(panel()!.querySelectorAll("button span"), (part) => part.textContent!).filter((text) => /^Nachteil durch \p{L}+$/u.test(text));
  expect(banes()).toEqual(["Nachteil durch Kränkelnd", "Nachteil durch Benommen", "Nachteil durch Benommen"]);
  expect(englishIn(shownTexts(sheet()!))).toEqual([]);
  await click(tab("Kampf"));
  expect(banes()).toEqual(["Nachteil durch Kränkelnd", "Nachteil durch Benommen"]);
  expect(englishIn(shownTexts(sheet()!))).toEqual([]);
});
