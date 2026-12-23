// The last roll of each player from the character sheet and what it changed, so it can be taken back.
import type { TPluginMessageComponent } from "@sharkord/plugin-sdk";
import { CONDITION_ATTRIBUTE, type Character, type CharacterPatch, type ConditionKey, type RolledValue } from "../contract";
import type { Language } from "../texts";

/** A roll's message as it was sent, in the language of the channel at that time. */
export type SentRoll = { messageId: number; content: string; components: TPluginMessageComponent[]; language: Language };

type Stored = number | boolean;
/** One stored value a roll may change; `read` gives nothing where it is no longer at its place. */
type Slot = { value: RolledValue; read: (character: Character) => Stored | undefined; write: (character: Character, to: Stored) => Character };
type Change = { slot: Slot; before: Stored; after: Stored };

/** `P`: the failed check a push rolled again, which stands again once the push is taken back. */
export type LastRoll<P> = { id: string; characterId: string; changes: Change[]; message?: SentRoll; pushed?: P; takenBack: boolean };

export const newRoll = <P>(characterId: string, more: Pick<LastRoll<P>, "message" | "pushed"> = {}): LastRoll<P> => ({
  // Not a counter: after a restart its numbers would name other rolls.
  id: crypto.randomUUID(),
  characterId,
  changes: [],
  takenBack: false,
  ...more,
});

const poolSlot = (pool: "hp" | "wp"): Slot => ({
  value: pool,
  read: (character) => character[pool].current,
  write: (character, to) => ({ ...character, [pool]: { ...character[pool], current: to } }),
});
const deathRollSlot = (count: "successes" | "failures"): Slot => ({
  value: count,
  read: ({ deathRolls }) => deathRolls[count],
  write: (character, to) => ({ ...character, deathRolls: { ...character.deathRolls, [count]: to } }),
});
const conditionSlot = (condition: ConditionKey): Slot => ({
  value: condition,
  read: ({ conditions }) => conditions[condition],
  write: (character, to) => ({ ...character, conditions: { ...character.conditions, [condition]: to } }),
});
const markSlot = (index: number, name: string): Slot => ({
  value: { advancement: name },
  read: ({ skills }) => (skills[index]?.name === name ? skills[index].advancement : undefined),
  write: (character, to) => ({ ...character, skills: character.skills.with(index, { ...character.skills[index]!, advancement: to as boolean }) }),
});

/** Everything a roll can change on a character. A roll that changes something else needs its slot here. */
const slotsOf = ({ skills }: Character): Slot[] => [
  poolSlot("hp"),
  poolSlot("wp"),
  deathRollSlot("successes"),
  deathRollSlot("failures"),
  ...(Object.keys(CONDITION_ATTRIBUTE) as ConditionKey[]).map(conditionSlot),
  ...skills.map(({ name }, index) => markSlot(index, name)),
];

export const changesBetween = (before: Character, after: Character): Change[] =>
  slotsOf(before).flatMap((slot) => {
    const [was, is] = [slot.read(before), slot.read(after)];
    return was === undefined || is === undefined || was === is ? [] : [{ slot, before: was, after: is }];
  });

/** The patch that puts back every value still as the roll left it, and the values another change has replaced since, which stay. */
export function undoChanges(stored: Character, changes: Change[]): { patch: CharacterPatch | undefined; kept: RolledValue[] } {
  const kept: RolledValue[] = [];
  let character = stored;
  for (const { slot, before, after } of changes) {
    const now = slot.read(stored);
    if (now === after) character = slot.write(character, before);
    else if (now !== before) kept.push(slot.value);
  }
  if (character === stored) return { patch: undefined, kept };
  const { hp, wp, deathRolls, conditions, skills } = character;
  return { patch: { hp, wp, deathRolls, conditions, skills }, kept };
}
