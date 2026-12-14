import type { Character, CharacterPatch, CharacterPush, CharacterView, CombatPush, MergedObjectKey } from "../contract";

// A record, so the compiler flags a key the contract adds or drops.
const MERGED_OBJECTS: Record<MergedObjectKey, true> = {
  hp: true,
  wp: true,
  attributes: true,
  conditions: true,
  damageBonus: true,
  coins: true,
};
const MERGED_KEYS = Object.keys(MERGED_OBJECTS) as MergedObjectKey[];

/** `patch` over `base` as the server applies it: MergedObjectKey objects merge one level deep, every other field is replaced. */
export function withPatch<T extends CharacterPatch>(base: T, patch: CharacterPatch): T {
  const result: Record<string, unknown> = { ...base, ...patch };
  for (const key of MERGED_KEYS) {
    if (patch[key]) result[key] = { ...base[key], ...patch[key] };
  }
  return result as T;
}

/** The own characters after one push; pushes about someone else's character (a game master gets those) change nothing. */
export function applyPush(list: CharacterView[], push: CharacterPush | CombatPush, ownUserId: number | undefined): CharacterView[] {
  switch (push.type) {
    case "character":
      if (push.character.ownerUserId !== ownUserId) return list;
      return upsert(list, { ...push.character, active: push.active });
    case "characterDeleted":
      return list.filter((character) => character.id !== push.characterId);
    case "activeCharacter":
      if (push.userId !== ownUserId) return list;
      return list.map((character) => ({ ...character, active: character.id === push.characterId }));
    default:
      return list;
  }
}

export function upsert(list: CharacterView[], view: CharacterView): CharacterView[] {
  const index = list.findIndex((character) => character.id === view.id);
  return index === -1 ? [...list, view] : list.with(index, view);
}

/** The text of a rejected action; the host passes the server's message through as is. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A rejected action's message sorted to the field its prefix names in `draft` (without the prefix), or to the whole form. */
export function splitError(message: string, draft: Character): { errors: Record<string, string>; formError?: string } {
  const path = errorField(message, draft);
  return path ? { errors: { [path]: message.slice(path.length + 2) } } : { errors: {}, formError: message };
}

/**
 * The field a rejection names when its "<path>: " prefix leads to a single
 * value of `character`, as "hp.max" or "skills[2].name" do; undefined for the
 * prefixes that name no field ("characterId", "access", "characters") and for
 * host errors without a prefix.
 */
export function errorField(message: string, character: Character): string | undefined {
  const path = /^([\w.[\]]+): /.exec(message)?.[1];
  if (path === undefined) return undefined;
  let value: unknown = character;
  for (const key of path.split(/[.[\]]+/).filter(Boolean)) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value === undefined || typeof value === "object" ? undefined : path;
}
