// Dice notation such as "d20", "2d6+1" or "3d6-2+1d4": terms joined by + or -,
// each either NdX (N dice with X sides, N defaults to 1) or a flat modifier.
// Kept free of Sharkord imports so the sheet and the tests can use it as is.

export const MAX_NOTATION_LENGTH = 100;
/** Dice in one roll, summed over all its terms. */
export const MAX_DICE = 100;
export const MIN_SIDES = 2;
export const MAX_SIDES = 1000;
/** Largest flat modifier, per term. */
export const MAX_MODIFIER = 1000;

export type DiceTerm = { kind: "dice"; sign: 1 | -1; count: number; sides: number };
export type ModifierTerm = { kind: "modifier"; value: number };
export type Term = DiceTerm | ModifierTerm;
export type RolledTerm = (DiceTerm & { rolls: number[] }) | ModifierTerm;
export type RollResult = { notation: string; terms: RolledTerm[]; total: number };

/** Returns one die's face, from 1 to `sides`. */
export type RollDie = (sides: number) => number;

export class DiceNotationError extends Error {
  override name = "DiceNotationError";
}

export const ROLL_HELP = `Example for the field term: 2d6+1 (at most ${MAX_DICE} dice, d${MIN_SIDES} to d${MAX_SIDES}, modifiers up to ${MAX_MODIFIER})`;

function invalid(notation: string, reason: string) {
  return new DiceNotationError(`Cannot roll ${notation}: ${reason}. ${ROLL_HELP}`);
}

/** Throws DiceNotationError naming the broken rule; whitespace is ignored. */
export function parseNotation(input: string): { notation: string; terms: Term[] } {
  const notation = input.replace(/\s+/g, "").toLowerCase();
  if (notation === "") {
    throw new DiceNotationError(`Cannot roll: there is nothing to roll. ${ROLL_HELP}`);
  }
  if (notation.length > MAX_NOTATION_LENGTH) {
    throw new DiceNotationError(`Cannot roll: the notation is longer than ${MAX_NOTATION_LENGTH} characters. ${ROLL_HELP}`);
  }

  const terms = splitTerms(notation);
  checkLimits(notation, terms);
  return { notation, terms };
}

function splitTerms(notation: string): Term[] {
  const termPattern = /([+-]?)(?:(\d*)d(\d+)|(\d+))/y;
  const terms: Term[] = [];
  while (termPattern.lastIndex < notation.length) {
    const start = termPattern.lastIndex;
    const match = termPattern.exec(notation);
    // Every term after the first needs its own sign, so "1d6d6" is no roll.
    if (!match || (start > 0 && match[1] === "")) {
      throw invalid(notation, `"${notation.slice(start)}" is not dice notation`);
    }
    terms.push(toTerm(match));
  }
  return terms;
}

function toTerm([, signText, countText, sidesText, modifierText]: RegExpExecArray): Term {
  const sign = signText === "-" ? -1 : 1;
  if (modifierText !== undefined) {
    return { kind: "modifier", value: sign * Number(modifierText) };
  }
  return { kind: "dice", sign, count: countText ? Number(countText) : 1, sides: Number(sidesText) };
}

function checkLimits(notation: string, terms: Term[]) {
  const diceTerms = terms.filter((term): term is DiceTerm => term.kind === "dice");
  if (diceTerms.length === 0) {
    throw invalid(notation, "there are no dice in it");
  }
  for (const term of terms) {
    checkTerm(notation, term);
  }
  const dice = diceTerms.reduce((sum, term) => sum + term.count, 0);
  if (dice > MAX_DICE) {
    throw invalid(notation, `that is more than ${MAX_DICE} dice`);
  }
}

function checkTerm(notation: string, term: Term) {
  if (term.kind === "modifier") {
    if (Math.abs(term.value) > MAX_MODIFIER) throw invalid(notation, `a modifier is above ${MAX_MODIFIER}`);
    return;
  }
  if (term.count < 1) throw invalid(notation, "a term needs at least 1 die");
  if (term.sides < MIN_SIDES || term.sides > MAX_SIDES) {
    throw invalid(notation, `dice have ${MIN_SIDES} to ${MAX_SIDES} sides`);
  }
}

export function roll(input: string, rollDie: RollDie): RollResult {
  const { notation, terms } = parseNotation(input);
  const rolled = terms.map((term): RolledTerm => {
    if (term.kind === "modifier") return term;
    return { ...term, rolls: Array.from({ length: term.count }, () => rollDie(term.sides)) };
  });
  const total = rolled.reduce((sum, term) => sum + termValue(term), 0);
  return { notation, terms: rolled, total };
}

function termValue(term: RolledTerm): number {
  if (term.kind === "modifier") return term.value;
  return term.sign * term.rolls.reduce((sum, value) => sum + value, 0);
}
