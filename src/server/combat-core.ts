// The combat rules without any Sharkord import: drawing cards and moving the turn.

export const MIN_CARD = 1;
export const MAX_CARD = 10;
/** One card per participant, so a combat holds at most this many. */
export const MAX_PARTICIPANTS = MAX_CARD - MIN_CARD + 1;
/** Every new round draws new cards; false keeps the first round's cards. */
export const REDRAW_EACH_ROUND = true;
const ALL_CARDS = Array.from({ length: MAX_PARTICIPANTS }, (_, index) => MIN_CARD + index);
export const MAX_NAME_LENGTH = 40;

/** A random whole number from 0 up to, not including, `limit`. */
export type RandomBelow = (limit: number) => number;

export type Participant = { name: string; card: number; userId?: number };
export type Combat = {
  round: number;
  /** index into `participants`, which are sorted by card, lowest first */
  current: number;
  participants: Participant[];
};
export type Entry = Omit<Participant, "card">;

export class CombatError extends Error {
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
  }
}

/** `count` different cards from MIN_CARD..MAX_CARD, in drawn order (Fisher-Yates). */
export function drawCards(count: number, randomBelow: RandomBelow): number[] {
  const deck = [...ALL_CARDS];
  for (let last = deck.length - 1; last > 0; last--) {
    const pick = randomBelow(last + 1);
    [deck[last], deck[pick]] = [deck[pick]!, deck[last]!];
  }
  return deck.slice(0, count);
}

function checkRoom(count: number) {
  if (count > MAX_PARTICIPANTS) {
    throw new CombatError("COMBAT_TOO_MANY", `more than ${MAX_PARTICIPANTS} participants; there are only ${MAX_PARTICIPANTS} cards, so remove someone first`);
  }
}

const byCard = (a: Participant, b: Participant) => a.card - b.card;

export function startCombat(entries: Entry[], randomBelow: RandomBelow): Combat {
  checkRoom(entries.length);
  if (entries.length === 0) {
    throw new CombatError("COMBAT_NO_PARTICIPANTS", "nobody but you is in your voice channel and the game master does not count; ask the players to join it, start, then add NPCs with /combat add <name> (add works only after start)");
  }
  const cards = drawCards(entries.length, randomBelow);
  const participants = entries.map((entry, index) => ({ ...entry, card: cards[index]! })).sort(byCard);
  return { round: 1, current: 0, participants };
}

/** Moves to the next participant; after the last one a new round begins. */
export function nextTurn(combat: Combat, randomBelow: RandomBelow): { combat: Combat; newRound: boolean } {
  if (combat.current + 1 < combat.participants.length) return { combat: { ...combat, current: combat.current + 1 }, newRound: false };
  const round = combat.round + 1;
  if (!REDRAW_EACH_ROUND) return { combat: { ...combat, round, current: 0 }, newRound: true };
  const redrawn = startCombat(combat.participants, randomBelow);
  return { combat: { ...redrawn, round }, newRound: true };
}

/** Sorts `participants`, which keep the old order so far; the turn stays with whoever has it. */
function arrange(combat: Combat, participants: Participant[]): Combat {
  const onTurn = participants[combat.current]!;
  const sorted = [...participants].sort(byCard);
  return { ...combat, participants: sorted, current: sorted.indexOf(onTurn) };
}

export function addParticipant(combat: Combat, entry: Entry, randomBelow: RandomBelow): Combat {
  checkRoom(combat.participants.length + 1);
  const used = new Set(combat.participants.map((participant) => participant.card));
  const free = ALL_CARDS.filter((card) => !used.has(card));
  const card = free[randomBelow(free.length)]!;
  return arrange(combat, [...combat.participants, { ...entry, card }]);
}

/** `first` and `second` are positions as shown, counted from 1. */
export function swapCards(combat: Combat, first: number, second: number): Combat {
  const count = combat.participants.length;
  for (const position of [first, second]) {
    if (!Number.isInteger(position) || position < 1 || position > count) {
      throw new CombatError("COMBAT_BAD_NUMBER", `positions are whole numbers from 1 to ${count}, as numbered in the tracker`);
    }
  }
  if (first === second) throw new CombatError("COMBAT_SAME_NUMBER", "swap needs two different positions, e.g. /combat swap 1 3");
  const [a, b] = [combat.participants[first - 1]!, combat.participants[second - 1]!];
  const swapped = combat.participants.map((participant) => {
    if (participant === a) return { ...a, card: b.card };
    if (participant === b) return { ...b, card: a.card };
    return participant;
  });
  return arrange(combat, swapped);
}
