import "../test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { CharacterPatch, CharacterView, RollPayload } from "../../contract";
import { applyPatch, checkExpected } from "../../server/character-schema";
import { sampleCharacter } from "../sample-character";
import { sdk } from "../sdk-mock";
import { click, closeStage, named, openSheet, resetStage, sheet, tab } from "./stage";

const asta = sampleCharacter({
  active: true,
  hp: { current: 9, max: 14 },
  wp: { current: 5, max: 11 },
  gear: [{ name: "Rope", quantity: 1 }],
});
const HEALED = 4;

/** what the server holds */
let stored: CharacterView;
/** the calls that reached the server and wait for it, oldest first */
let queue: { name: string; serve: () => void }[];

beforeEach(resetStage);
afterEach(closeStage);

/** a roll that changes the character, as the server counts it: on what is stored when its turn comes */
function rollChange(payload: RollPayload): CharacterPatch {
  if (payload.kind === "rest") return { hp: { current: Math.min(stored.hp.max, stored.hp.current + HEALED) }, conditions: { ...(payload.condition && { [payload.condition]: false }) } };
  if (payload.kind === "deathRoll") return { deathRolls: { successes: stored.deathRolls.successes + 1 } };
  if (payload.kind === "push") return { conditions: { [payload.condition]: true } };
  return {};
}
const rollAnswer = (payload: RollPayload) =>
  payload.kind === "rest" ? { rest: payload.rest, hp: HEALED, wp: 0, healed: [], posted: true } : { value: 14, rolls: [17], keptIndex: 0, outcome: payload.kind === "deathRoll" ? "success" : "failure" };

/** opens the sheet on a server that takes each change only when told to, with the server's own rules for a patch */
async function open(character: CharacterView = asta) {
  stored = character;
  queue = [];
  const save = (patch: CharacterPatch) => {
    const { active, ...character } = stored;
    stored = { ...applyPatch(character, patch), active };
    sdk.push({ type: "character", character: stored, active: true });
  };
  const onServer = (name: string, work: (payload: never) => unknown) => {
    sdk.answers[name] = (payload) =>
      new Promise((resolve, reject) => {
        const serve = () => {
          try {
            resolve(work(payload as never));
          } catch (error) {
            reject(error);
          }
        };
        queue.push({ name, serve });
      });
  };
  onServer("char.update", ({ patch, expected }: { patch: CharacterPatch; expected?: CharacterPatch }) => {
    if (expected) checkExpected(stored, expected);
    save(patch);
    return stored;
  });
  onServer("roll", (payload: RollPayload) => {
    save(rollChange(payload));
    return rollAnswer(payload);
  });
  sdk.answers["char.get"] = async () => stored;
  await openSheet([character]);
}

/** serves the oldest waiting call of that name */
const serve = (name: "char.update" | "roll") =>
  act(async () => {
    const [call] = queue.splice(queue.findIndex((waiting) => waiting.name === name), 1);
    call!.serve();
  });
const buttonFrom = (start: string) => Array.from(sheet()!.querySelectorAll("button")).find((button) => button.textContent!.startsWith(start));
const field = (label: string) => document.getElementById(Array.from(sheet()!.querySelectorAll("label")).find((candidate) => candidate.textContent === label)!.htmlFor) as HTMLInputElement;
const alerts = () => Array.from(sheet()!.querySelectorAll('[role="alert"]')).map((alert) => alert.textContent);
/** a click as the mouse makes it: the focus moves first, which saves what was typed */
async function press(target: HTMLElement | undefined) {
  await act(async () => target!.focus());
  await click(target);
}
async function type(label: string, value: string) {
  const input = field(label);
  await act(async () => input.focus());
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const leave = () => act(async () => (document.activeElement as HTMLElement).blur());
/** a rest whose card is open already */
const rest = () => press(buttonFrom("Stretch rest"));

const HP_CHANGED = "Not saved: HP changed in the meantime – please try again.";

test("a number, −1 and a rest in quick succession, the rest served before the −1: the healing stays and a message names the HP", async () => {
  await open();
  await press(buttonFrom("Rest"));
  await type("HP", "5");
  await press(named("HP −1"));
  await rest();
  await serve("char.update");
  // The −1 counted from 5 and is on its way.
  await serve("roll");
  expect(stored.hp.current).toBe(9);
  await serve("char.update");
  expect([stored.hp.current, alerts(), field("HP").value]).toEqual([9, [HP_CHANGED], "9"]);
  await click(named("HP −1"));
  await serve("char.update");
  expect([stored.hp.current, alerts()]).toEqual([8, []]);
});

test("the same in the order the server gets them: number, −1, then the rest heals from there", async () => {
  await open();
  await press(buttonFrom("Rest"));
  await type("HP", "5");
  await press(named("HP −1"));
  await serve("char.update");
  await rest();
  await serve("char.update");
  await serve("roll");
  expect([stored.hp.current, alerts()]).toEqual([8, []]);
});

test("a number the rest overtakes is not saved over the healing, its −1 is dropped and a message names the HP", async () => {
  await open();
  await press(buttonFrom("Rest"));
  await type("HP", "5");
  await press(named("HP −1"));
  await rest();
  await serve("roll");
  await serve("char.update");
  expect([stored.hp.current, queue, alerts()]).toEqual([13, [], [HP_CHANGED]]);
});

type Case = { name: string; character?: CharacterView; roll: () => Promise<void>; change: () => Promise<void>; kept: CharacterPatch; message: string };
const dying: CharacterView = { ...asta, hp: { current: 0, max: 14 } };
const push = async () => {
  await click(named(`Roll ${asta.skills[0]!.name} (${asta.skills[0]!.value})`));
  await serve("roll");
  await press(Array.from(sheet()!.querySelectorAll('[role="group"] button')).find((button) => button.textContent === "Angry") as HTMLElement);
};
const angryToggle = () => sheet()!.querySelectorAll<HTMLElement>("section button[aria-pressed]");
const CASES: Case[] = [
  {
    name: "a rest, then −1",
    roll: async () => {
      await press(buttonFrom("Rest"));
      await rest();
    },
    change: () => press(named("HP −1")),
    kept: { hp: { current: 13 } },
    message: HP_CHANGED,
  },
  {
    name: "a rest, then a typed number",
    roll: async () => {
      await press(buttonFrom("Rest"));
      await rest();
    },
    change: async () => {
      await type("HP", "3");
      await leave();
    },
    kept: { hp: { current: 13 } },
    message: HP_CHANGED,
  },
  {
    name: "a death roll, then a circle",
    character: dying,
    roll: () => press(buttonFrom("Death roll")),
    change: () => press(sheet()!.querySelectorAll<HTMLElement>('[role="group"] button[aria-pressed]')[1]),
    kept: { deathRolls: { successes: 1, failures: 0 } },
    message: "Not saved: Death rolls changed in the meantime – please try again.",
  },
  {
    name: "a push, then its condition by hand",
    character: { ...asta, conditions: { ...asta.conditions, angry: false } },
    roll: push,
    change: () => press(Array.from(angryToggle()).find((button) => button.textContent === "Angry")),
    kept: { conditions: { ...asta.conditions, angry: true } },
    message: "Not saved: Conditions changed in the meantime – please try again.",
  },
];

test.each(CASES)("what a roll changed is not overwritten by a click made before its answer, and a message names it: $name", async ({ character, roll, change, kept, message }) => {
  await open(character);
  await roll();
  await change();
  await serve("roll");
  await serve("char.update");
  expect(stored).toMatchObject(kept);
  expect(alerts()).toEqual([message]);
});

test("Use after WP changed elsewhere spends nothing, and a message names the WP", async () => {
  await open({ ...asta, abilities: [{ name: "Leap", kind: "heroic", wpCost: "3" }] });
  // The push never arrives, as after a lost connection.
  stored = { ...stored, wp: { current: 1, max: 11 } };
  await click(buttonFrom("Use"));
  await serve("char.update");
  expect([stored.wp.current, alerts()]).toEqual([1, ["Not saved: WP changed in the meantime – please try again."]]);
});

test("a change of another value does not refuse a step", async () => {
  await open();
  stored = { ...stored, wp: { current: 1, max: 11 }, hp: { current: 9, max: 12 } };
  await click(named("HP −1"));
  await serve("char.update");
  expect([stored.hp, alerts()]).toEqual([{ current: 8, max: 12 }, []]);
});

test("a second number typed while the first is on its way is saved over it, also when it is the old value again", async () => {
  await open();
  await type("HP", "5");
  await leave();
  await type("HP", "9");
  await leave();
  expect(queue).toHaveLength(2);
  await serve("char.update");
  await serve("char.update");
  expect([stored.hp.current, alerts()]).toEqual([9, []]);
});

test("a number typed after a step still on its way is refused with a message once the step is saved", async () => {
  await open();
  await click(named("HP −1"));
  await type("HP", "3");
  await leave();
  await serve("char.update");
  await serve("char.update");
  expect([stored.hp.current, alerts()]).toEqual([8, [HP_CHANGED]]);
});

test("the message of a refused number stays when another number sent with it is saved after it", async () => {
  await open();
  await type("HP", "5");
  await type("WP", "3");
  await leave();
  stored = { ...stored, hp: { current: 12, max: 14 } };
  await serve("char.update");
  await serve("char.update");
  expect([stored.hp.current, stored.wp.current, alerts()]).toEqual([12, 3, [HP_CHANGED]]);
});

test("a waiting circle whose count a death roll changed is not made, and a message says so", async () => {
  await open(dying);
  await type("WP", "3");
  await press(sheet()!.querySelectorAll<HTMLElement>('[role="group"] button[aria-pressed]')[1]);
  await press(buttonFrom("Death roll"));
  await serve("roll");
  await serve("char.update");
  expect([stored.deathRolls.successes, stored.wp.current, queue]).toEqual([1, 3, []]);
  expect(alerts()).toEqual(["Not saved: “Death roll successes: 2 of 3” came too late."]);
});

test("a waiting click whose tab was left is not made, and a message says so", async () => {
  await open();
  await click(tab("Gear"));
  await type("Gold", "5");
  await press(named("Remove Rope"));
  await click(tab("Fight"));
  await serve("char.update");
  expect([stored.coins.gold, stored.gear.length, queue, alerts()]).toEqual([5, 1, [], ["Not saved: “Remove Rope” came too late."]]);
});

test("a typed WP is not saved over WP changed since the typing began, and a message names them", async () => {
  await open();
  await type("WP", "3");
  stored = { ...stored, wp: { current: 1, max: 11 } };
  await leave();
  await serve("char.update");
  expect([stored.wp.current, alerts()]).toEqual([1, ["Not saved: WP changed in the meantime – please try again."]]);
});

test("a typed WP is refused over WP a push changed since the typing began, though the field knows the new value by then", async () => {
  await open();
  await type("WP", "3");
  stored = { ...stored, wp: { current: 1, max: 11 } };
  await act(async () => sdk.push({ type: "character", character: stored, active: true }));
  await leave();
  await serve("char.update");
  expect([stored.wp.current, alerts()]).toEqual([1, ["Not saved: WP changed in the meantime – please try again."]]);
});

test("a click that waited longer than 10 s is not made, and a message says so", async () => {
  await open();
  await type("HP", "5");
  await press(named("HP −1"));
  const now = Date.now;
  Date.now = () => now() + 10_001;
  try {
    await serve("char.update");
  } finally {
    Date.now = now;
  }
  expect([stored.hp.current, queue, alerts()]).toEqual([5, [], ["Not saved: “HP −1” came too late."]]);
});

test("a third number typed between the answers to the first two is saved over the second", async () => {
  await open();
  for (const value of ["5", "7"]) {
    await type("HP", value);
    await leave();
  }
  await serve("char.update");
  expect(field("HP").value).toBe("7");
  await type("HP", "3");
  await leave();
  await serve("char.update");
  await serve("char.update");
  expect([stored.hp.current, alerts()]).toEqual([3, []]);
});
