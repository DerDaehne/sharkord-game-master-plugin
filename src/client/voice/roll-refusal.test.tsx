import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { sampleCharacter } from "../sample-character";
import { resetUserData, sdk, setUserData } from "../sdk-mock";
import { click, closeStage, openSheet, resetStage, sheet } from "./stage";

const asta = sampleCharacter({
  active: true,
  skills: [{ name: "Sneaking", attribute: "AGL", value: 14, trained: true, advancement: false }],
  weapons: [{ name: "Broadsword", grip: "1h", range: "2", damage: "2d6+1", durability: 15, features: "" }],
});
/** the host's words for a player without the right to roll */
const HOST_REFUSAL = "This action is not available.";
const REFUSED = {
  en: "Not rolled: you are not allowed to roll on this server. Ask an admin of the server for the permission “Roll dice”.",
  de: "Nicht gewürfelt: Du darfst auf diesem Server nicht würfeln. Bitte einen Admin des Servers um das Recht „Roll dice“.",
};

beforeEach(() => {
  resetStage();
  resetUserData();
});
afterEach(() => {
  closeStage();
  resetUserData();
});

const alerts = () => Array.from(sheet()!.querySelectorAll('[role="alert"]'), (alert) => alert.textContent);
const buttonNamed = (name: RegExp) => Array.from(sheet()!.querySelectorAll("button")).find((button) => name.test(button.getAttribute("aria-label") ?? button.textContent!));
const refuse = (message: string) => (sdk.answers.roll = () => Promise.reject(new Error(message)));
const rollSkill = () => click(buttonNamed(/^(Roll|Würfeln): Sneaking|^Roll Sneaking/));

type Roll = { kind: string; hp?: number; make: () => Promise<void> };
const ROLLS: Roll[] = [
  { kind: "skill", make: rollSkill },
  {
    kind: "damage",
    make: async () => {
      await click(buttonNamed(/^(Fight|Kampf)$/));
      await click(buttonNamed(/: (Damage|Schaden)/));
    },
  },
  {
    kind: "rest",
    make: async () => {
      await click(buttonNamed(/^(Rest|Rasten)$/));
      await click(buttonNamed(/^(Round rest|Rundenrast)/));
    },
  },
  { kind: "deathRoll", hp: 0, make: () => click(buttonNamed(/^(Roll death roll|Todeswurf würfeln|Würfeln: Todeswurf)/)) },
  {
    kind: "push",
    make: async () => {
      sdk.answers.roll = async () => ({ value: 14, rolls: [17], keptIndex: 0, outcome: "failure" });
      await rollSkill();
      refuse(HOST_REFUSAL);
      await click(Array.from(sheet()!.querySelectorAll<HTMLElement>('[role="group"] button:not([aria-pressed])')).at(0));
    },
  },
];
const CASES = ROLLS.flatMap((roll) => (["en", "de"] as const).map((language) => ({ ...roll, language })));

test.each(CASES)("without the right to roll the sheet says so in its own language and names whom to ask: $kind, $language", async ({ kind, hp = 9, make, language }) => {
  refuse(HOST_REFUSAL);
  await openSheet([{ ...asta, hp: { current: hp, max: 14 } }]);
  act(() => setUserData({ language }));
  await make();
  expect((sdk.payloads[sdk.calls.lastIndexOf("roll")] as { kind: string }).kind).toBe(kind);
  expect(alerts()).toEqual([REFUSED[language]]);
});

test.each(["ROLL_NO_WRITE: You may not write in this channel.", "Insufficient permissions", "This action is not available here.", "This command is not available."])(
  "every other refusal of a roll stays as it came: %s",
  async (message) => {
    refuse(message);
    await openSheet([asta]);
    act(() => setUserData({ language: "de" }));
    await rollSkill();
    expect(alerts()).toEqual([`Nicht gewürfelt: ${message}`]);
  },
);
