import { expect, test } from "bun:test";
import {
  addParticipant,
  CombatError,
  drawCards,
  MAX_PARTICIPANTS,
  nextTurn,
  startCombat,
  swapCards,
  type Combat,
  type RandomBelow,
} from "./combat-core";

/** A small linear congruential source; the same seed always gives the same draws. */
function seeded(seed: number): RandomBelow {
  let state = seed;
  return (limit) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * limit);
  };
}

const names = (count: number) => Array.from({ length: count }, (_, index) => ({ name: `P${index + 1}`, userId: index + 1 }));
const cardsOf = (combat: Combat) => combat.participants.map((participant) => participant.card);
/** Cards 3, 5, 8 on Ann, Bo, Cy, in that order of turn. */
const fixed: Combat = {
  round: 1,
  current: 1,
  participants: [
    { name: "Ann", card: 3 },
    { name: "Bo", card: 5 },
    { name: "Cy", card: 8 },
  ],
};

test("4 participants always get different cards from 1 to 10, over 1000 draws", () => {
  for (let run = 0; run < 1000; run++) {
    const cards = drawCards(4, seeded(run));
    expect(cards).toHaveLength(4);
    expect(new Set(cards).size).toBe(4);
    expect(cards.every((card) => Number.isInteger(card) && card >= 1 && card <= 10)).toBe(true);
  }
});

test("10 participants always get a permutation of 1 to 10, over 1000 draws", () => {
  const seen = new Set<string>();
  for (let run = 0; run < 1000; run++) {
    const cards = drawCards(10, seeded(run));
    expect([...cards].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    seen.add(cards.join());
  }
  expect(seen.size).toBeGreaterThan(900);
});

test("the shuffle asks for a number below the size of the part not yet fixed, from 10 down to 2", () => {
  const limits: number[] = [];
  drawCards(10, (limit) => {
    limits.push(limit);
    return limit - 1;
  });
  expect(limits).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2]);
});

test("a source that always answers 0 draws a known deck", () => {
  expect(drawCards(10, () => 0)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 1]);
});

test("the draw uses the random source it is given", () => {
  const always = (index: number): RandomBelow => (limit) => Math.min(index, limit - 1);

  expect(drawCards(3, always(0))).not.toEqual(drawCards(3, always(5)));
});

test("a combat starts sorted by card, lowest first, with the turn on the first", () => {
  const combat = startCombat(names(6), seeded(3));

  expect(combat.round).toBe(1);
  expect(combat.current).toBe(0);
  expect(cardsOf(combat)).toEqual([...cardsOf(combat)].sort((a, b) => a - b));
  expect(combat.participants.map((participant) => participant.name).sort()).toEqual(names(6).map((entry) => entry.name).sort());
});

test("more than 10 participants cannot start", () => {
  expect(() => startCombat(names(MAX_PARTICIPANTS + 1), seeded(1))).toThrow(
    "COMBAT_TOO_MANY: More than 10 participants. There are only 10 cards, so remove someone first.",
  );
  expect(startCombat(names(MAX_PARTICIPANTS), seeded(1)).participants).toHaveLength(10);
});

test("a combat without participants cannot start", () => {
  expect(() => startCombat([], seeded(1))).toThrow(
    "COMBAT_NO_PARTICIPANTS: Nobody but you is in your voice channel, and the game master does not count. Ask the players to join it, start, then add NPCs with /db-combat, sub = add, who = <name> (add works only after start).",
  );
});

test("next moves the turn on without touching the cards", () => {
  const combat = nextTurn(fixed, seeded(1));

  expect(combat).toEqual({ ...fixed, current: 2 });
});

test("after the last participant a new round draws new, still different cards", () => {
  const start = startCombat(names(8), seeded(5));
  let combat: Combat = { ...start, current: 7 };

  for (let round = 2; round < 50; round++) {
    const next = nextTurn(combat, seeded(round));
    expect(next.round).toBe(round);
    expect(next.current).toBe(0);
    expect(new Set(cardsOf(next)).size).toBe(8);
    expect(cardsOf(next)).toEqual([...cardsOf(next)].sort((a, b) => a - b));
    combat = { ...next, current: 7 };
  }
  expect(cardsOf(combat)).not.toEqual(cardsOf(start));
});

test("a new round keeps every participant", () => {
  const next = nextTurn({ ...fixed, current: 2 }, seeded(2));

  expect(next.participants.map((participant) => participant.name).sort()).toEqual(["Ann", "Bo", "Cy"]);
});

test("swap exchanges the two cards and sorts again, the turn staying with its holder", () => {
  const swapped = swapCards(fixed, 1, 3);

  expect(swapped.participants).toEqual([
    { name: "Cy", card: 3 },
    { name: "Bo", card: 5 },
    { name: "Ann", card: 8 },
  ]);
  expect(swapped.participants[swapped.current]!.name).toBe("Bo");
  const movedTurn = swapCards({ ...fixed, current: 0 }, 1, 3);
  expect(movedTurn.participants[movedTurn.current]!.name).toBe("Ann");
  expect(movedTurn.current).toBe(2);
});

test("swap refuses positions that do not exist and the same position twice", () => {
  for (const [first, second] of [[0, 1], [1, 4], [Number.NaN, 2], [1.5, 2]] as const) {
    expect(() => swapCards(fixed, first, second)).toThrow(
      "COMBAT_BAD_NUMBER: Positions are whole numbers from 1 to 3, as numbered in the tracker.",
    );
  }
  expect(() => swapCards(fixed, 2, 2)).toThrow("COMBAT_SAME_NUMBER: Swap needs two different positions, e.g. who = 1, with = 3.");
  expect(() => swapCards(fixed, 2, 2)).toThrow(CombatError);
});

test("an added participant gets an unused card and the turn stays put", () => {
  for (let run = 0; run < 200; run++) {
    const added = addParticipant(fixed, { name: "Orc" }, seeded(run));
    const orc = added.participants.find((participant) => participant.name === "Orc")!;
    expect([3, 5, 8]).not.toContain(orc.card);
    expect(new Set(cardsOf(added)).size).toBe(4);
    expect(added.participants[added.current]!.name).toBe("Bo");
  }
});

test("a participant added with the lowest card sorts first and moves the turn index", () => {
  const free = (limit: number) => Math.min(0, limit - 1);

  const added = addParticipant(fixed, { name: "Orc" }, free);

  expect(added.participants[0]!.name).toBe("Orc");
  expect(added.current).toBe(2);
});

test("an 11th participant cannot be added", () => {
  const full = startCombat(names(10), seeded(4));

  expect(() => addParticipant(full, { name: "Orc" }, seeded(1))).toThrow(/COMBAT_TOO_MANY/);
});
