import { createCallAction, usePush, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { useSyncExternalStore } from "react";
import { isCharChanged, type CharacterPatch, type CharacterView, type GameMasterContract } from "../contract";
import { applyPush, errorMessage, upsert } from "./character-list";

const callAction = createCallAction<GameMasterContract>();

export type CharactersState = { status: "loading" | "ready" | "failed"; characters: CharacterView[]; error?: string };

// One list for every component of this plugin: the first one mounted loads it,
// pushes keep it current while any is mounted.
let state: CharactersState = { status: "loading", characters: [] };
const listeners = new Set<() => void>();
let loadRun = 0;
let pushesDuringLoad: { push: GameMasterContract["push"]; ownUserId: number | undefined }[] | undefined;

function setState(next: CharactersState) {
  state = next;
  listeners.forEach((listener) => listener());
}

// Unmounted components get no pushes, so the first mount after the last
// unmount loads afresh.
function subscribe(listener: () => void) {
  if (listeners.size === 0) load();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    // What was listed, or is still loading, misses every push from now on, so the next mount must not show it.
    if (listeners.size > 0) return;
    state = { status: "loading", characters: [] };
    loadRun++;
  };
}

// A push that arrives after the request started wins over the snapshot's entry,
// so pushes received meanwhile are replayed on top of it in arrival order.
async function load() {
  const run = ++loadRun;
  pushesDuringLoad = [];
  try {
    const snapshot = await callAction("char.listMine");
    if (run !== loadRun) return;
    const characters = pushesDuringLoad.reduce((list, { push, ownUserId }) => applyPush(list, push, ownUserId), snapshot);
    setState({ status: "ready", characters });
  } catch (error) {
    if (run === loadRun) setState({ ...state, status: "failed", error: errorMessage(error) });
  } finally {
    if (run === loadRun) pushesDuringLoad = undefined;
  }
}

function receive(push: GameMasterContract["push"], ownUserId: number | undefined) {
  if (pushesDuringLoad) pushesDuringLoad.push({ push, ownUserId });
  else setState({ ...state, characters: applyPush(state.characters, push, ownUserId) });
}

/** The signed-in user's characters, kept current by the server's pushes. */
export function useCharacters(): CharactersState {
  const ownUserId = useStoreSelector((store) => store.ownUserId);
  usePush<GameMasterContract>((push) => receive(push, ownUserId));
  return useSyncExternalStore(subscribe, () => state);
}

/** The character the user marked active, which the voice sheet opens and the badges show. */
export function useActiveCharacter(): CharacterView | undefined {
  return useCharacters().characters.find((character) => character.active);
}

/** The own character as the list holds it now; none while nothing shows the list. */
export const savedCharacter = (characterId: string) => state.characters.find((character) => character.id === characterId);

const keep = (view: CharacterView) => {
  // An answer after the last unmount: what it brings would miss the pushes that follow.
  if (listeners.size > 0) setState({ ...state, characters: upsert(state.characters, view) });
  return view;
};

// Its push usually came first, but one sent while the connection was down never does: every further try would be refused over the old values.
async function readChanged(characterId: string) {
  try {
    keep(await callAction("char.get", { characterId }));
  } catch {
    // The refusal itself reaches the user.
  }
}

/** The character actions; each rejects with the server's message and updates the shared list on success. */
export const characterActions = {
  create: async (name: string) => keep(await callAction("char.create", { name })),
  /** With `expected`, a refusal that isCharChanged knows means another change came first and nothing was saved; the list then holds that change. */
  update: async (characterId: string, patch: CharacterPatch, expected?: CharacterPatch) => {
    try {
      return keep(await callAction("char.update", { characterId, patch, ...(expected && { expected }) }));
    } catch (error) {
      if (isCharChanged(errorMessage(error))) await readChanged(characterId);
      throw error;
    }
  },
  remove: async (characterId: string) => {
    await callAction("char.delete", { characterId });
    setState({ ...state, characters: state.characters.filter((character) => character.id !== characterId) });
  },
  setActive: async (characterId: string | null) => {
    await callAction("char.setActive", { characterId });
    setState({ ...state, characters: state.characters.map((character) => ({ ...character, active: character.id === characterId })) });
  },
};
