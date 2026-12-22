import { describe, expect, test } from "bun:test";
import type { CharacterPatch } from "../contract";
import { applyPush, errorField, splitError, withoutSent, withPatch } from "./character-list";
import { sampleCharacter } from "./sample-character";

const OWN = 7;
const first = sampleCharacter({ active: true });
const second = sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000002", name: "Brann" });
const foreign = sampleCharacter({ id: "9:00000000-0000-4000-8000-000000000003", ownerUserId: 9, name: "Other" });

describe("withoutSent", () => {
  const abilities = sampleCharacter().abilities;

  test("an entry that still has the sent value is dropped, one changed since or added since stays", () => {
    const sent: CharacterPatch = { name: "Asta", kin: "Elf", abilities };
    expect(withoutSent({ name: "Asta", kin: "Dwarf", abilities, notes: "" }, sent)).toEqual({ kin: "Dwarf", notes: "" });
  });

  test("a list edited since the save stays whole, also when its content equals the sent one", () => {
    expect(withoutSent({ abilities: [...abilities] }, { abilities })).toEqual({ abilities });
  });

  test("a merged object loses only the subfields that still have the sent value", () => {
    const sent: CharacterPatch = { hp: { current: 4 }, wp: { current: 3, max: 9 } };
    expect(withoutSent({ hp: { current: 4, max: 15 }, wp: { current: 5, max: 9 }, coins: { gold: 1 } }, sent)).toEqual({
      hp: { max: 15 },
      wp: { current: 5 },
      coins: { gold: 1 },
    });
  });

  test("a merged object with nothing left is dropped, so nothing counts as unsaved", () => {
    expect(withoutSent({ hp: { current: 4 }, conditions: { dazed: false } }, { hp: { current: 4 }, conditions: { dazed: false } })).toEqual({});
  });
});

describe("splitError", () => {
  test("a field error goes to its field without the prefix and not to the form", () => {
    const split = splitError("hp.max: Must be a whole number from 1 to 30.", sampleCharacter());
    expect(split).toEqual({ errors: { "hp.max": "Must be a whole number from 1 to 30." } });
  });

  test("a message that names no field goes to the form whole", () => {
    expect(splitError("No such character. Reload the list.", sampleCharacter())).toEqual({ errors: {}, formError: "No such character. Reload the list." });
  });

  test("every server sentence without a field goes to the form whole", () => {
    for (const message of [
      "No such character. Reload the list.",
      "You already have 10 characters. Delete one first.",
      "Only the game master can see the whole party.",
      "You are not connected to this voice channel.",
      "Your account was not found. Sign in again.",
      "This character was saved by a newer plugin version. Update the plugin.",
      "This character's stored data is invalid. Ask the game master to delete it.",
    ]) {
      expect(splitError(message, sampleCharacter())).toEqual({ errors: {}, formError: message });
    }
  });
});

describe("applyPush", () => {
  test("a pushed character keeps the active flag the push carries", () => {
    const changed = { ...first, hp: { current: 4, max: 14 } };
    const list = applyPush([first], { type: "character", character: changed, active: true }, OWN);
    expect(list[0]!.active).toBe(true);
  });

  test("a pushed own character replaces the listed one in place", () => {
    const changed = { ...second, hp: { current: 3, max: 14 } };
    const list = applyPush([first, second], { type: "character", character: changed, active: false }, OWN);
    expect(list.map((character) => character.name)).toEqual(["Asta", "Brann"]);
    expect(list[1]!.hp).toEqual({ current: 3, max: 14 });
  });

  test("a pushed character of another user is ignored", () => {
    const list = applyPush([first], { type: "character", character: foreign, active: true }, OWN);
    expect(list).toEqual([first]);
  });

  test("a deleted character leaves the list", () => {
    const list = applyPush([first, second], { type: "characterDeleted", characterId: first.id }, OWN);
    expect(list.map((character) => character.id)).toEqual([second.id]);
  });

  test("a new own active character marks exactly that one active", () => {
    const list = applyPush([first, second], { type: "activeCharacter", userId: OWN, characterId: second.id }, OWN);
    expect(list.map((character) => character.active)).toEqual([false, true]);
  });

  test("another user's active character changes nothing", () => {
    const list = applyPush([first, second], { type: "activeCharacter", userId: 9, characterId: null }, OWN);
    expect(list.map((character) => character.active)).toEqual([true, false]);
  });

  test("pushes about other things than the own characters leave the list as it is", () => {
    const list = [first, second];
    expect(applyPush(list, { type: "yourTurn", channelId: 20, name: "Asta" }, OWN)).toBe(list);
    expect(applyPush(list, { type: "voiceState", userId: OWN, state: null }, OWN)).toBe(list);
    expect(applyPush(list, { type: "secretRoll", userId: OWN, name: "Asta", text: "d20 = 4", lang: "en" }, OWN)).toBe(list);
  });
});

describe("withPatch", () => {
  test("merged objects keep the fields the patch leaves out", () => {
    expect(withPatch(first, { hp: { current: 2 } }).hp).toEqual({ current: 2, max: 14 });
  });

  test("one death roll count keeps the other", () => {
    expect(withPatch(sampleCharacter({ deathRolls: { successes: 1, failures: 0 } }), { deathRolls: { failures: 2 } }).deathRolls).toEqual({ successes: 1, failures: 2 });
  });

  test("lists are replaced whole", () => {
    expect(withPatch(first, { gear: [] }).gear).toEqual([]);
  });

  test("two patches combine into one", () => {
    expect(withPatch<CharacterPatch>({ hp: { max: 20 } }, { hp: { current: 5 } })).toEqual({ hp: { max: 20, current: 5 } });
  });
});

describe("errorField", () => {
  test("a field path names the field", () => {
    expect(errorField("hp.max: Must be a whole number from 1 to 30.", first)).toBe("hp.max");
    expect(errorField("skills[0].name: Must be 1 to 40 characters long.", first)).toBe("skills[0].name");
  });

  test("sentences and prefixes that name no single value are no field", () => {
    expect(errorField("No such character. Reload the list.", first)).toBeUndefined();
    expect(errorField("You already have 10 characters. Delete one first.", first)).toBeUndefined();
    expect(errorField("skills: Must have at most 60 entries.", first)).toBeUndefined();
    expect(errorField("You do not have access to this action.", first)).toBeUndefined();
  });
});
