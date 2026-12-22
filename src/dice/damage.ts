// A weapon's damage as a roll: the text on the sheet plus the damage bonus that goes with the weapon.
// The sheet shows it and the server rolls it, so both work it out here.
import { damageAttribute, type SkillKey } from "../content";
import type { Character, DamageBonus, Weapon } from "../contract";
import type { Language } from "../texts";
import { DiceNotationError, parseNotation } from "./dice";

/** Dice notation for a damage as typed, "W" for a die as in German included; undefined for a text that is no roll. */
export function damageNotation(damage: string, bonus: DamageBonus): string | undefined {
  try {
    // Read without the bonus first: "7" or nothing at all would become a roll with it.
    const { notation } = parseNotation(damage.toLowerCase().replaceAll("w", "d"));
    return bonus === "none" ? notation : parseNotation(`${notation}+${bonus}`).notation;
  } catch (error) {
    if (error instanceof DiceNotationError) return undefined;
    throw error;
  }
}

/** What the character rolls for a hit with the weapon; `chosen` is the skill picked for one the catalog does not know. */
export function weaponDamage({ damageBonus }: Pick<Character, "damageBonus">, weapon: Weapon, chosen?: SkillKey): string | undefined {
  const attribute = damageAttribute(weapon, chosen);
  const bonus = attribute === "STR" || attribute === "AGL" ? damageBonus[attribute] : "none";
  return damageNotation(weapon.damage, bonus);
}

const DIE_LETTER: Record<Language, string> = { en: "d", de: "W" };

/** Notation as a reader of the language writes it: "2W8 + W4". */
export const shownNotation = (notation: string, language: Language) =>
  notation.replaceAll("d", DIE_LETTER[language]).replace(/(?<=.)[+-]/g, " $& ");
