import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { InitiativeProps } from "../../contract";
import { sampleCharacter } from "../sample-character";
import { sdk } from "../sdk-mock";
import { chosenTab, click, closeStage, named, openSheet, panel, press, resetStage, sheet, tabs } from "./stage";

const VOICE = 20;
const VIEWER = 7;
const asta = sampleCharacter({ active: true });
const order: InitiativeProps["participants"] = [
  { name: "Asta", card: 2, userId: VIEWER },
  { name: "Brann", card: 5, userId: 8 },
  { name: "Orc", card: 9 },
];

beforeEach(() => {
  resetStage();
  sdk.currentVoiceChannelId = VOICE;
});
afterEach(async () => {
  closeStage();
  sdk.currentVoiceChannelId = undefined;
  // lets the combat's store notice that nothing is mounted any more
  await act(async () => {});
});

const push = (combat: InitiativeProps | null) => act(async () => sdk.push({ type: "combat", channelId: VOICE, combat }));
const turnOf = (current: number, round = 1, participants = order) => push({ round, current, participants });
/** as the server does it: the combat, then the word to the one whose turn it is */
async function beginOwnTurn(round = 1, participants = order) {
  await turnOf(0, round, participants);
  await act(async () => sdk.push({ type: "yourTurn", channelId: 1, name: "Asta" }));
}
const tabTexts = () => tabs().map((tab) => tab.textContent);
const fightTab = () => tabs()[1];
/** what stands right below the Fight tab's heading */
const firstInFight = () => panel()!.querySelector("section h2")!.nextElementSibling!;
const rows = () => Array.from(firstInFight().querySelectorAll("li"), (row) => row.textContent);
/** the region that speaks the turn; the roll's result has the other one */
const announcement = () => Array.from(sheet()!.querySelectorAll('[role="status"]')).at(-1)!;

test("the initiative order stands first in Fight, follows the pushes and goes with the combat", async () => {
  await openSheet([asta]);
  await click(fightTab());
  const withoutCombat = firstInFight().textContent;
  await turnOf(1);
  const second = [firstInFight().querySelector("strong")?.textContent, rows()];
  await turnOf(2, 3);
  const third = [firstInFight().querySelector("strong")?.textContent, rows()];
  await push(null);

  expect(second).toEqual(["Round 1", ["1Astacard 2", "▸2BrannOn turncard 5", "3Orccard 9"]]);
  expect(third).toEqual(["Round 3", ["1Astacard 2", "2Branncard 5", "▸3OrcOn turncard 9"]]);
  expect([firstInFight().textContent === withoutCombat, withoutCombat?.startsWith("Movement")]).toEqual([true, true]);
});

test("one who joins or reloads during a combat sees its order and the mark, and nothing is announced", async () => {
  sdk.answers["combat.state"] = async () => ({ round: 2, current: 0, participants: order });
  await openSheet([asta]);
  const marked = tabTexts();
  await click(fightTab());

  expect([marked, rows()[0], announcement().textContent]).toEqual([["Skills", "Fight Your turn", "Gear", "Notes"], "▸1AstaYour turncard 2", ""]);
});

test("the Fight tab says Your turn on the viewer's turn alone, whichever tab is open, and the open tab stays", async () => {
  await openSheet([asta]);
  const seen: unknown[] = [];
  const note = () => seen.push([...tabTexts(), chosenTab()]);
  await turnOf(1);
  note();
  await turnOf(2);
  note();
  await turnOf(0);
  note();
  await click(fightTab());
  note();
  await turnOf(1);
  note();
  await turnOf(0);
  await push(null);
  note();

  expect(seen).toEqual([
    ["Skills", "Fight", "Gear", "Notes", "Skills"],
    ["Skills", "Fight", "Gear", "Notes", "Skills"],
    ["Skills", "Fight Your turn", "Gear", "Notes", "Skills"],
    ["Skills", "Fight Your turn", "Gear", "Notes", "Fight Your turn"],
    ["Skills", "Fight", "Gear", "Notes", "Fight"],
    ["Skills", "Fight", "Gear", "Notes", "Fight"],
  ]);
});

test("the start of the viewer's turn leaves an open card open", async () => {
  await openSheet([asta]);
  await press(named("Card: Sneaking"));
  await beginOwnTurn();

  expect([sheet()!.querySelector('[role="region"] h3')?.textContent, tabTexts()[1]]).toEqual(["Sneaking", "Fight Your turn"]);
});

test("a turn is announced once as it begins: not again when someone is added, anew for the next one, and gone after it", async () => {
  await openSheet([asta]);
  await turnOf(1);
  const before = announcement().textContent;
  await beginOwnTurn();
  const spoken = announcement().firstElementChild;
  await turnOf(0, 1, [...order, { name: "Wolf", card: 10 }]);
  const afterAdd = [announcement().firstElementChild === spoken, announcement().textContent];
  // the viewer acts last and first again in the next round
  await beginOwnTurn(2);
  const next = [announcement().firstElementChild === spoken, announcement().textContent];
  await turnOf(1, 2);
  const after = announcement().textContent;
  // the combat of the third turn, before the word that it is the viewer's
  await turnOf(0, 3);

  expect([before, afterAdd, next, after, announcement().textContent]).toEqual(["", [true, "Your turn: Asta"], [false, "Your turn: Asta"], "", ""]);
});

test("while the host has not said who the viewer is, a non-player character's turn is not theirs", async () => {
  sdk.ownUserId = undefined as unknown as number;
  await openSheet([asta]);
  await turnOf(2);

  expect(tabTexts()).toEqual(["Skills", "Fight", "Gear", "Notes"]);
});

test("a turn in a combat the voice channel does not show is not announced", async () => {
  await openSheet([asta]);
  await act(async () => sdk.push({ type: "yourTurn", channelId: 1, name: "Asta" }));

  expect(announcement().textContent).toBe("");
});
