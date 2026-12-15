import type { CharacterPush, CharacterView, CombatPush } from "../contract";
import { upsert } from "./character-list";

export type PartyUpdate = { characters: CharacterView[]; reload: boolean };

/**
 * The game master's party after one push. The voice party (`voiceOnly`) lists
 * each voice user's active character, and the client does not know who is in
 * the voice channel, so a push it cannot place asks for a reload instead.
 */
export function applyPartyPush(list: CharacterView[], push: CharacterPush | CombatPush, voiceOnly: boolean): PartyUpdate {
  switch (push.type) {
    case "character": {
      const listed = list.some((character) => character.id === push.character.id);
      if (!listed && voiceOnly) return { characters: list, reload: true };
      return { characters: upsert(list, { ...push.character, active: push.active }), reload: false };
    }
    case "characterDeleted":
      return { characters: list.filter((character) => character.id !== push.characterId), reload: false };
    case "activeCharacter":
      if (voiceOnly) return { characters: list, reload: true };
      return { characters: list.map((character) => markActive(character, push.userId, push.characterId)), reload: false };
    default:
      return { characters: list, reload: false };
  }
}

function markActive(character: CharacterView, userId: number, activeId: string | null): CharacterView {
  return character.ownerUserId === userId ? { ...character, active: character.id === activeId } : character;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * A request function that bundles reloads: the first request runs `reload`
 * `intervalMs` later, requests until then join it, and a request during a
 * running reload waits for it to settle plus another interval.
 */
export function createReloadThrottle(reload: () => Promise<unknown>, intervalMs: number, wait = delay): () => void {
  let queued = false;
  let chain: Promise<unknown> = Promise.resolve();
  return () => {
    if (queued) return;
    queued = true;
    chain = chain
      .then(() => wait(intervalMs))
      .then(() => {
        queued = false;
        return reload();
      })
      .catch(() => {});
  };
}
