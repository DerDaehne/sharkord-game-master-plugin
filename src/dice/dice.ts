// Dice notation such as "d20", "2d6+1" or "3d6-2+1d4": terms joined by + or -,
// each either NdX (N dice with X sides, N defaults to 1) or a flat modifier.
// Kept free of Sharkord imports so the sheet and the tests can use it as is.
import { TEXTS, TextError, type Texts } from "../texts";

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

type Reason = (t: Texts) => string;

/** A whole sentence without a code, ending in the help for the term field. */
export class DiceNotationError extends TextError {
  override name = "DiceNotationError";

  constructor(sentence: Reason) {
    super("", sentence);
  }
}

const help: Reason = (t) => t.server.dice.help(MAX_DICE, MIN_SIDES, MAX_SIDES, MAX_MODIFIER);
export const ROLL_HELP = help(TEXTS.en);

function invalid(notation: string, reason: Reason) {
  return new DiceNotationError((t) => t.server.dice.cannotRoll(notation, reason(t), help(t)));
}

/** A roll refused before there is a notation to name. */
export function cannotRoll(reason: Reason) {
  return new DiceNotationError((t) => t.server.dice.cannotRollAtAll(reason(t), help(t)));
}

/** Throws DiceNotationError naming the broken rule; whitespace is ignored. */
export function parseNotation(input: string): { notation: string; terms: Term[] } {
  const notation = input.replace(/\s+/g, "").toLowerCase();
  if (notation === "") {
    throw cannotRoll((t) => t.server.dice.nothing);
  }
  if (notation.length > MAX_NOTATION_LENGTH) {
    throw cannotRoll((t) => t.server.dice.tooLong(MAX_NOTATION_LENGTH));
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
      throw invalid(notation, (t) => t.server.dice.notNotation(notation.slice(start)));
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
    throw invalid(notation, (t) => t.server.dice.noDice);
  }
  for (const term of terms) {
    checkTerm(notation, term);
  }
  const dice = diceTerms.reduce((sum, term) => sum + term.count, 0);
  if (dice > MAX_DICE) {
    throw invalid(notation, (t) => t.server.dice.tooManyDice(MAX_DICE));
  }
}

function checkTerm(notation: string, term: Term) {
  if (term.kind === "modifier") {
    if (Math.abs(term.value) > MAX_MODIFIER) throw invalid(notation, (t) => t.server.dice.modifierTooBig(MAX_MODIFIER));
    return;
  }
  if (term.count < 1) throw invalid(notation, (t) => t.server.dice.noDie);
  if (term.sides < MIN_SIDES || term.sides > MAX_SIDES) {
    throw invalid(notation, (t) => t.server.dice.sides(MIN_SIDES, MAX_SIDES));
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
