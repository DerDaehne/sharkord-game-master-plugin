import type { Character, CharacterPatch, CharacterView, GameMasterContract, MergedObjectKey } from "../contract";

// A record, so the compiler flags a key the contract adds or drops.
const MERGED_OBJECTS: Record<MergedObjectKey, true> = {
  hp: true,
  deathRolls: true,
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

/** What `base` holds in the fields and subfields that `patch` names: the `expected` of a change made from `base`. */
export function valuesUnder(base: CharacterPatch, patch: CharacterPatch): CharacterPatch {
  const [values, changes] = [base, patch] as Record<string, any>[];
  const under = (key: string) => (key in MERGED_OBJECTS ? Object.fromEntries(Object.keys(changes![key]).map((field) => [field, values![key][field]])) : values![key]);
  return Object.fromEntries(Object.keys(patch).map((key) => [key, under(key)]));
}

/**
 * What of `patch` a successful save of `sent` leaves unsaved: an entry goes only while it still holds the very value sent,
 * MergedObjectKey objects per subfield; a list edited since stays whole.
 */
export function withoutSent(patch: CharacterPatch, sent: CharacterPatch): CharacterPatch {
  const rest: Record<string, unknown> = {};
  const sentValues: Record<string, unknown> = sent;
  for (const [key, value] of Object.entries(patch)) {
    const left = key in MERGED_OBJECTS ? changedSubfields(value, sentValues[key]) : value;
    if (left !== undefined && !Object.is(left, sentValues[key])) rest[key] = left;
  }
  return rest as CharacterPatch;
}

/** The subfields of `value` that differ from `sent`'s; undefined when none does, so no empty object counts as a change. */
function changedSubfields(value: unknown, sent: unknown): object | undefined {
  const sentFields = (sent ?? {}) as Record<string, unknown>;
  const changed = Object.entries(value as object).filter(([field, current]) => !Object.is(current, sentFields[field]));
  return changed.length > 0 ? Object.fromEntries(changed) : undefined;
}

/** The own characters after one push; pushes about someone else's character (a game master gets those) change nothing. */
export function applyPush(list: CharacterView[], push: GameMasterContract["push"], ownUserId: number | undefined): CharacterView[] {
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
 * messages without a prefix: whole sentences and host errors.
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
