// A Dragonbane check: one d20 against a skill or attribute value, two with a
// boon or a bane. Kept free of Sharkord imports like dice.ts. The rule is not
// checked against the rule book yet; if play shows it differs, only these
// constants and outcomeOf change.
import { MAX_DEATH_ROLLS, type CheckMode, type DeathRolls } from "../contract";
import type { RollDie } from "./dice";

export const CHECK_DIE_SIDES = 20;
/** A kept 1 is a dragon: a success, even against the value 0. */
export const DRAGON_FACE = 1;
/** A kept 20 is a demon: a failure, even against the value 20. */
export const DEMON_FACE = 20;
/** The same range as a skill's value on the sheet. */
export const MIN_CHECK_VALUE = 0;
export const MAX_CHECK_VALUE = 20;

export type CheckOutcome = "success" | "failure" | "dragon" | "demon";

/** What the check-roll component draws; every reader of the channel sees it. */
export type CheckResult = {
  value: number;
  mode?: CheckMode;
  /** one die, or two with a boon or a bane */
  rolls: number[];
  /** index into `rolls` of the die that counts */
  keptIndex: number;
  outcome: CheckOutcome;
};

/** A boon keeps the lower of two dice, a bane the higher. */
export function rollCheck(value: number, mode: CheckMode | undefined, rollDie: RollDie): CheckResult {
  const rolls = Array.from({ length: mode ? 2 : 1 }, () => rollDie(CHECK_DIE_SIDES));
  const kept = mode === "bane" ? Math.max(...rolls) : Math.min(...rolls);
  return { value, mode, rolls, keptIndex: rolls.indexOf(kept), outcome: outcomeOf(kept, value) };
}

function outcomeOf(face: number, value: number): CheckOutcome {
  if (face === DRAGON_FACE) return "dragon";
  if (face === DEMON_FACE) return "demon";
  return face <= value ? "success" : "failure";
}

/** A kept dragon or demon marks the rolled skill for advancement. */
export const marksAdvancement = (outcome: CheckOutcome) => outcome === "dragon" || outcome === "demon";

/** What a death roll adds: a dragon is two successes, a demon two failures. */
const DEATH_ROLL_COUNTS: Record<CheckOutcome, DeathRolls> = {
  success: { successes: 1, failures: 0 },
  failure: { successes: 0, failures: 1 },
  dragon: { successes: 2, failures: 0 },
  demon: { successes: 0, failures: 2 },
};

/** The counts after a death roll with this outcome, each at most MAX_DEATH_ROLLS. */
export function countDeathRoll({ successes, failures }: DeathRolls, outcome: CheckOutcome): DeathRolls {
  const added = DEATH_ROLL_COUNTS[outcome];
  return {
    successes: Math.min(MAX_DEATH_ROLLS, successes + added.successes),
    failures: Math.min(MAX_DEATH_ROLLS, failures + added.failures),
  };
}

/** Whether one count is full, so there is nothing left to roll for. */
export const deathRollsDecided = ({ successes, failures }: DeathRolls) => successes >= MAX_DEATH_ROLLS || failures >= MAX_DEATH_ROLLS;
