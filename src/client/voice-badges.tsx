import { createCallAction, usePush, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { useEffect, useSyncExternalStore, type CSSProperties } from "react";
import type { CharacterPush, GameMasterContract, Pool, PublicCharacterState } from "../contract";
import { useLanguage } from "./language";

const callAction = createCallAction<GameMasterContract>();

type VoiceStatePush = Extract<CharacterPush, { type: "voiceState" }>;
type States = Map<number, PublicCharacterState>;

// The public state of everyone with an active character in the viewer's voice
// channel, shared by every card and row: one snapshot per channel, then pushes.
let states: States = new Map();
let loadedChannelId: number | undefined;
let loadRun = 0;
let pushesDuringLoad: VoiceStatePush[] | undefined;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

function reset() {
  states = new Map();
  loadedChannelId = undefined;
  pushesDuringLoad = undefined;
  loadRun++;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    // Unmounted components get no pushes, so the states go stale. A remount in
    // the same task (React's strict mode does one) keeps them: no push can
    // arrive before a microtask runs.
    queueMicrotask(() => {
      if (listeners.size === 0) reset();
    });
  };
}

function showChannel(channelId: number | undefined) {
  if (channelId === loadedChannelId) return;
  reset();
  loadedChannelId = channelId;
  notify();
  if (channelId !== undefined) load(channelId);
}

// A push that arrives after the request started wins over the snapshot's entry.
async function load(channelId: number) {
  const run = loadRun;
  pushesDuringLoad = [];
  const entries = await callAction("char.voiceState", { channelId }).catch((error: unknown) => {
    console.warn("Game Master: the voice badges could not load; they show what is pushed from now on.", error);
    return [];
  });
  if (run !== loadRun) return;
  const snapshot: States = new Map(entries.map(({ userId, state }) => [userId, state]));
  states = pushesDuringLoad.reduce(withPush, snapshot);
  pushesDuringLoad = undefined;
  notify();
}

function withPush(current: States, push: VoiceStatePush): States {
  const next = new Map(current);
  if (push.state) next.set(push.userId, push.state);
  else next.delete(push.userId);
  return next;
}

// Every mounted badge passes this to usePush, so a push arrives once per badge; applying it again changes nothing.
function receive(push: GameMasterContract["push"]) {
  if (push.type !== "voiceState") return;
  if (pushesDuringLoad) {
    pushesDuringLoad.push(push);
    return;
  }
  states = withPush(states, push);
  notify();
}

/** The user's public state, only while the viewer is connected to `channelId`: pushes reach no one else. */
function useVoiceState(channelId: number, userId: number): PublicCharacterState | undefined {
  const currentChannelId = useStoreSelector((store) => store.currentVoiceChannelId);
  usePush<GameMasterContract>(receive);
  useEffect(() => showChannel(currentChannelId), [currentChannelId]);
  const state = useSyncExternalStore(subscribe, () => states.get(userId));
  return currentChannelId === channelId ? state : undefined;
}

type SlotProps = { channelId: number; userId: number };

const pool = (label: string, { current, max }: Pool) => `${label} ${current}/${max}`;

const BADGE: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 4,
  maxWidth: 220,
  padding: "1px 6px",
  borderRadius: 4,
  background: "rgb(0 0 0 / 0.65)",
  color: "white",
  fontSize: 11,
  lineHeight: "16px",
};
const CONDITION: CSSProperties = { padding: "0 4px", border: "1px solid currentColor", borderRadius: 3, textTransform: "capitalize" };
const ROW: CSSProperties = { fontSize: 11, color: "var(--muted-foreground)", whiteSpace: "nowrap" };

/** HP, WP and the active conditions of the user's active character, in the corner of their video card. */
export function VoiceCardBadge({ channelId, userId }: SlotProps) {
  const state = useVoiceState(channelId, userId);
  const { language, texts: t } = useLanguage();
  if (!state) return null;
  // Lower case in the text, capitalised by the style, as the condition keys always showed.
  const conditions = state.conditions.map((condition) => ({ key: condition, text: t.conditions[condition].toLowerCase() }));
  const description = [state.name, pool(t.pools.hp, state.hp), pool(t.pools.wp, state.wp), ...conditions.map(({ text }) => text)].join(", ");
  return (
    <span lang={language} role="img" aria-label={description} title={description} style={BADGE}>
      <span>
        {pool(t.pools.hp, state.hp)} {pool(t.pools.wp, state.wp)}
      </span>
      {conditions.map(({ key, text }) => (
        <span key={key} style={CONDITION}>
          {text}
        </span>
      ))}
    </span>
  );
}

/** The HP of the user's active character in their sidebar row, as text only: one renders per user in every voice channel. */
export function VoiceRowHp({ channelId, userId }: SlotProps) {
  const state = useVoiceState(channelId, userId);
  const { language, texts: t } = useLanguage();
  return state ? (
    <span lang={language} style={ROW}>
      {pool(t.pools.hp, state.hp)}
    </span>
  ) : null;
}
