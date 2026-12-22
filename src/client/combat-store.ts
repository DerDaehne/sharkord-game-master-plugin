import { createCallAction, usePush, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { useEffect, useSyncExternalStore } from "react";
import type { GameMasterContract, InitiativeProps } from "../contract";

const callAction = createCallAction<GameMasterContract>();

// The combat of the viewer's voice channel, shared by every component: one
// snapshot per channel, then pushes, each of which carries the whole combat. The
// server also pushes on every join, so a snapshot refused before the join or
// missed changes after a reconnect are made up for.
let combat: InitiativeProps | null = null;
let loadedChannelId: number | undefined;
let loadRun = 0;
const listeners = new Set<() => void>();

function show(next: InitiativeProps | null) {
  combat = next;
  listeners.forEach((listener) => listener());
}

function reset() {
  loadedChannelId = undefined;
  loadRun++;
  show(null);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    // Unmounted components get no pushes, so the combat goes stale. A remount in
    // the same task (React's strict mode does one) keeps it: no push can arrive
    // before a microtask runs.
    queueMicrotask(() => {
      if (listeners.size === 0) reset();
    });
  };
}

function showChannel(channelId: number | undefined) {
  if (channelId === loadedChannelId) return;
  reset();
  loadedChannelId = channelId;
  if (channelId !== undefined) load(channelId);
}

async function load(channelId: number) {
  const run = loadRun;
  const snapshot = await callAction("combat.state", { channelId }).catch((error: unknown) => {
    console.warn("Game Master: the running combat could not load; it shows with the next push.", error);
    return null;
  });
  if (run === loadRun) show(snapshot);
}

// Every component that uses the combat passes this to usePush, so a push arrives once per component; applying it again changes nothing.
function receive(push: GameMasterContract["push"]) {
  if (push.type !== "combat" || push.channelId !== loadedChannelId) return;
  // Newer than a snapshot still under way, whose answer is dropped.
  loadRun++;
  show(push.combat);
}

/** The combat that runs in the viewer's voice channel; null without one, outside voice and while it loads. */
export function useCombat(): InitiativeProps | null {
  const channelId = useStoreSelector((store) => store.currentVoiceChannelId);
  usePush<GameMasterContract>(receive);
  useEffect(() => showChannel(channelId), [channelId]);
  // The render between a move and the effect must not show the old channel's combat.
  return useSyncExternalStore(subscribe, () => (channelId === loadedChannelId ? combat : null));
}

/** Whether the turn in the viewer's voice channel is this user's; never for a non-player character's turn. */
export function useIsOnTurn(userId: number | undefined): boolean {
  const combat = useCombat();
  return userId !== undefined && combat?.participants[combat.current]?.userId === userId;
}
