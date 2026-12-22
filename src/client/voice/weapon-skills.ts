import { useState } from "react";
import { normalizeName, type SkillKey } from "../../content";

const storageKey = (characterId: string, weaponName: string) => `game-master:weapon-skill:${characterId}:${normalizeName(weaponName)}`;

// The browser refuses its storage where the user blocks it; the choice then lasts until the sheet closes.
function stored(key: string): SkillKey | undefined {
  try {
    return localStorage.getItem(key) || undefined;
  } catch {
    return undefined;
  }
}

/** The weapon skill picked for each weapon the catalog does not know, by its name, remembered on this device. */
export function useWeaponSkills(characterId: string) {
  const [picked, setPicked] = useState<ReadonlyMap<string, SkillKey>>(new Map());
  const skillOf = (weaponName: string) => {
    const key = storageKey(characterId, weaponName);
    return picked.get(key) ?? stored(key);
  };
  const pick = (weaponName: string, skill: SkillKey) => {
    const key = storageKey(characterId, weaponName);
    setPicked(new Map(picked).set(key, skill));
    try {
      localStorage.setItem(key, skill);
    } catch {
      // Remembering is a convenience: the choice still counts.
    }
  };
  return { skillOf, pick };
}
