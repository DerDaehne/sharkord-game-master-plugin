import { createCallAction, usePush } from "@sharkord/plugin-sdk/client";
import { useSyncExternalStore } from "react";
import { ERROR_PREFIX, type CharacterPatch, type CharacterPush, type CharacterView, type CombatPush, type GameMasterContract } from "../contract";
import { errorMessage } from "./character-list";
import { applyPartyPush, createReloadThrottle } from "./party";

const callAction = createCallAction<GameMasterContract>();
const RELOAD_INTERVAL_MS = 1000;

export type PartyState = {
  status: "loading" | "ready" | "noAccess" | "failed";
  /** only the active characters of the users in the game master's voice channel */
  voiceOnly: boolean;
  characters: CharacterView[];
  /** characters a push reported deleted since the page opened; others may only have left the list */
  deletedIds: string[];
  error?: string;
};

const closed: PartyState = { status: "loading", voiceOnly: false, characters: [], deletedIds: [] };
let state = closed;
const listeners = new Set<() => void>();
let open = false;
let closeTimer: ReturnType<typeof setTimeout> | undefined;
let loadRun = 0;
let reloadAfterRun = 0;
let pushesDuringLoad: (CharacterPush | CombatPush)[] | undefined;

// A load that started after the request (an opening, Refresh, the filter)
// already answers it; closing the page ends the request's run as well.
const requestReload = createReloadThrottle(async () => {
  if (reloadAfterRun === loadRun) await load();
}, RELOAD_INTERVAL_MS);

function setState(next: PartyState) {
  state = next;
  listeners.forEach((listener) => listener());
}

// The host's development build mounts every component twice in a row
// (StrictMode), so closing waits a tick: a remount at once keeps the list and
// its single request.
function subscribe(listener: () => void) {
  clearTimeout(closeTimer);
  if (!open) {
    open = true;
    load();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) closeTimer = setTimeout(close, 0);
  };
}

// A closed page misses every push, so the next opening loads afresh.
function close() {
  open = false;
  loadRun++;
  pushesDuringLoad = undefined;
  state = closed;
}

// A push that arrives after the request started wins over the snapshot's entry,
// so pushes received meanwhile are replayed on top of it in arrival order.
async function load() {
  const run = ++loadRun;
  const { voiceOnly, deletedIds } = state;
  pushesDuringLoad = [];
  try {
    const characters = await callAction("char.listParty", { voiceOnly });
    if (run !== loadRun) return;
    const pushes = pushesDuringLoad;
    pushesDuringLoad = undefined;
    setState({ status: "ready", voiceOnly, characters, deletedIds });
    pushes.forEach(receive);
  } catch (error) {
    if (run !== loadRun) return;
    pushesDuringLoad = undefined;
    const message = errorMessage(error);
    const noAccess = message.startsWith(`${ERROR_PREFIX.access}: `);
    setState({ status: noAccess ? "noAccess" : "failed", voiceOnly, characters: [], deletedIds, error: message });
  }
}

function receive(push: CharacterPush | CombatPush) {
  if (pushesDuringLoad) return void pushesDuringLoad.push(push);
  if (state.status !== "ready") return;
  if (push.type === "characterDeleted") setState({ ...state, deletedIds: [...state.deletedIds, push.characterId] });
  const update = applyPartyPush(state.characters, push, state.voiceOnly);
  if (update.characters !== state.characters) setState({ ...state, characters: update.characters });
  if (!update.reload) return;
  reloadAfterRun = loadRun;
  requestReload();
}

/** The party as the game master sees it, loaded once per opening and kept current by the server's pushes. */
export function useParty(): PartyState {
  usePush<GameMasterContract>(receive);
  return useSyncExternalStore(subscribe, () => state);
}

function reloadShowing(voiceOnly: boolean) {
  setState({ ...state, status: "loading", voiceOnly });
  return load();
}

/** What the game master page does besides showing the party; `update` rejects with the server's message. */
export const partyActions = {
  refresh: () => reloadShowing(state.voiceOnly),
  showVoiceOnly: (voiceOnly: boolean) => reloadShowing(voiceOnly),
  update: async (characterId: string, patch: CharacterPatch) => {
    const view = await callAction("char.update", { characterId, patch });
    setState({ ...state, characters: state.characters.map((character) => (character.id === view.id ? view : character)) });
    return view;
  },
};
