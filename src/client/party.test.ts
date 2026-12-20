import { expect, test } from "bun:test";
import { applyPartyPush, createReloadThrottle } from "./party";
import { sampleCharacter } from "./sample-character";

const asta = sampleCharacter({ active: true });
const brann = sampleCharacter({ id: "8:00000000-0000-4000-8000-000000000002", ownerUserId: 8, name: "Brann", active: true });
const ylva = sampleCharacter({ id: "8:00000000-0000-4000-8000-000000000003", ownerUserId: 8, name: "Ylva", active: false });

test("a push about a listed character replaces only that entry and needs no reload", () => {
  const changed = { ...brann, hp: { current: 3, max: 14 } };
  for (const voiceOnly of [false, true]) {
    const result = applyPartyPush([asta, brann], { type: "character", character: changed, active: true }, voiceOnly);
    expect(result).toEqual({ characters: [asta, changed], reload: false });
  }
});

test("a push about an unlisted character is added to the full party", () => {
  const result = applyPartyPush([asta], { type: "character", character: ylva, active: false }, false);
  expect(result).toEqual({ characters: [asta, ylva], reload: false });
});

test("a push about an unlisted character reloads the voice party instead of guessing whether it belongs", () => {
  // brann has the same owner as ylva, so only the character id tells them apart
  const result = applyPartyPush([asta, brann], { type: "character", character: ylva, active: false }, true);
  expect(result).toEqual({ characters: [asta, brann], reload: true });
});

test("a deleted character leaves the list without a reload, and its owner's other characters stay", () => {
  for (const voiceOnly of [false, true]) {
    const result = applyPartyPush([asta, brann, ylva], { type: "characterDeleted", characterId: brann.id }, voiceOnly);
    expect(result).toEqual({ characters: [asta, ylva], reload: false });
  }
});

test("a new active character marks only that owner's characters in the full party", () => {
  const result = applyPartyPush([asta, brann, ylva], { type: "activeCharacter", userId: 8, characterId: ylva.id }, false);
  expect(result.reload).toBe(false);
  expect(result.characters.map((character) => [character.name, character.active])).toEqual([
    ["Asta", true],
    ["Brann", false],
    ["Ylva", true],
  ]);
});

test("a new active character reloads the voice party, which lists only active characters", () => {
  const result = applyPartyPush([asta, brann], { type: "activeCharacter", userId: 8, characterId: ylva.id }, true);
  expect(result).toEqual({ characters: [asta, brann], reload: true });
});

test("pushes that are not about characters leave the list as it is", () => {
  const list = [asta];
  const voiceState = applyPartyPush(list, { type: "voiceState", userId: 7, state: null }, true);
  const turn = applyPartyPush(list, { type: "yourTurn", channelId: 3, name: "Asta" }, true);
  const secretRoll = applyPartyPush(list, { type: "secretRoll", userId: 7, name: "Asta", text: "d20 = 4", lang: "en" }, true);
  expect(voiceState.characters).toBe(list);
  expect(turn.characters).toBe(list);
  expect(secretRoll.characters).toBe(list);
  expect([voiceState.reload, turn.reload, secretRoll.reload]).toEqual([false, false, false]);
});

// The wait resolves only when the test says the interval has passed, and records how long it was asked to be.
function manualClock() {
  const pending: (() => void)[] = [];
  const requestedMs: number[] = [];
  return {
    wait: (ms: number) => {
      requestedMs.push(ms);
      return new Promise<void>((resolve) => pending.push(resolve));
    },
    elapse: async () => {
      await Bun.sleep(0);
      pending.shift()?.();
      await Bun.sleep(0);
    },
    waiting: () => pending.length,
    requestedMs,
  };
}

test("ten reload requests within one interval end in one reload, after the interval", async () => {
  const clock = manualClock();
  let reloads = 0;
  const request = createReloadThrottle(async () => void reloads++, 1000, clock.wait);
  for (let i = 0; i < 10; i++) request();
  await Bun.sleep(0);
  expect(reloads).toBe(0);
  expect(clock.requestedMs).toEqual([1000]);
  await clock.elapse();
  expect(reloads).toBe(1);
  expect(clock.waiting()).toBe(0);
});

test("a request while a reload runs waits for it and a further interval, so two never overlap", async () => {
  const clock = manualClock();
  let running = 0;
  let overlapped = false;
  let finish = () => {};
  const reload = () => {
    running++;
    overlapped ||= running > 1;
    return new Promise<void>((resolve) => (finish = resolve)).then(() => void running--);
  };
  const request = createReloadThrottle(reload, 1000, clock.wait);
  request();
  await clock.elapse();
  expect(running).toBe(1);
  request();
  request();
  await clock.elapse();
  expect(clock.waiting()).toBe(0);
  finish();
  await Bun.sleep(0);
  expect(clock.waiting()).toBe(1);
  await clock.elapse();
  expect(running).toBe(1);
  finish();
  await Bun.sleep(0);
  expect(running).toBe(0);
  expect(overlapped).toBe(false);
  expect(clock.requestedMs).toEqual([1000, 1000]);
});

test("a failed reload does not stop later requests from reloading", async () => {
  const clock = manualClock();
  let reloads = 0;
  const request = createReloadThrottle(async () => {
    reloads++;
    throw new Error("offline");
  }, 1000, clock.wait);
  request();
  await clock.elapse();
  request();
  await clock.elapse();
  expect(reloads).toBe(2);
});
