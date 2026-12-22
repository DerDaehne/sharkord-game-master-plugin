import { createCallAction, usePush, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { useCallback, useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { CharacterPush, GameMasterContract, Pool, PublicCharacterState } from "../contract";
import type { Texts } from "../texts";
import { useIsOnTurn } from "./combat-store";
import { useLanguage, useTexts } from "./language";
import { meterWidth } from "./sheet/controls";

const callAction = createCallAction<GameMasterContract>();

type VoiceStatePush = Extract<CharacterPush, { type: "voiceState" }>;
type States = Map<number, PublicCharacterState>;

// The public state of everyone with an active character in the viewer's voice
// channel, shared by every card and row: one snapshot per channel, then pushes. The
// server also pushes everyone's on a join, so a snapshot refused before the join or
// missed changes after a reconnect are made up for.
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

/** The HP as both slots write them; at 0 a word says it too. */
const hpText = (t: Texts, hp: Pool) => (hp.current === 0 ? `${pool(t.pools.hp, hp)} ${t.voice.down}` : pool(t.pools.hp, hp));

const BADGE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  // Shrinks with the card instead of running out of it.
  minWidth: 0,
  maxWidth: 220,
  padding: "2px 6px 3px",
  borderRadius: 4,
  background: "rgb(0 0 0 / 0.65)",
  color: "white",
  fontSize: 11,
  lineHeight: "16px",
};
// One line that ends in an ellipsis. Not white-space: nowrap, which would make the host's box around the badge
// at least as wide as the text, and so wider than a small card.
const ONE_LINE: CSSProperties = { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 1, wordBreak: "break-all", overflow: "hidden" };
const TOP_LINE: CSSProperties = { display: "flex", alignItems: "center", gap: 6 };
const NAME: CSSProperties = { ...ONE_LINE, minWidth: 0, fontSize: 12, fontWeight: 600 };
// The host's colours follow its theme, the badge is dark in both.
const TURN_COLOR = "#fcd34d";
// Drawn inside the badge, so nothing moves with the turn.
const BADGE_ON_TURN: CSSProperties = { ...BADGE, boxShadow: `inset 0 0 0 2px ${TURN_COLOR}` };
const TURN_MARK: CSSProperties = { flex: "none", padding: "0 5px", borderRadius: 3, background: TURN_COLOR, color: "black", fontWeight: 600, whiteSpace: "nowrap" };
const LINE: CSSProperties = { display: "flex", flexWrap: "wrap", columnGap: 8, rowGap: 2, whiteSpace: "nowrap" };
const HP_TRACK: CSSProperties = { display: "block", height: 3, borderRadius: 2, overflow: "hidden", background: "rgb(255 255 255 / 0.3)" };
const CONDITIONS: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 2 };
const CONDITION: CSSProperties = { padding: "0 4px", border: "1px solid currentColor", borderRadius: 3, textTransform: "capitalize" };
const ROW: CSSProperties = { fontSize: 11, color: "var(--muted-foreground)", whiteSpace: "nowrap" };

/** Below this height a card has room for three lines of the badge above the name the host shows at its bottom. */
const SMALL_CARD_HEIGHT = 140;

/** Whether the card around the badge is small, as every other card is while one is pinned. The host does not tell a plugin, so it is measured. */
function useSmallCard() {
  const [small, setSmall] = useState(false);
  const ref = useCallback((badge: HTMLElement | null) => {
    // The badge's offset parent is the corner the host puts it in, and that one's is the card.
    const card = (badge?.offsetParent as HTMLElement | null | undefined)?.offsetParent;
    if (!card) return;
    const measure = () => setSmall(card.clientHeight < SMALL_CARD_HEIGHT);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, []);
  return [ref, small] as const;
}

/**
 * In the corner of the user's video card: whether it is their turn, and the name, HP, WP and active conditions of
 * their active character. The turn shows without a character too, and in a channel that shows no values.
 */
export function VoiceCardBadge({ channelId, userId }: SlotProps) {
  const state = useVoiceState(channelId, userId);
  const isOwnChannel = useStoreSelector((store) => store.currentVoiceChannelId) === channelId;
  const onTurn = useIsOnTurn(userId) && isOwnChannel;
  const { language, texts: t } = useLanguage();
  const [ref, small] = useSmallCard();
  if (!state && !onTurn) return null;
  const description = [...(onTurn ? [t.cards.onTurn] : []), ...(state ? [stateText(t, state)] : [])].join(", ");
  return (
    <span ref={ref} lang={language} role="img" aria-label={description} title={description} style={onTurn ? BADGE_ON_TURN : BADGE}>
      <span style={TOP_LINE}>
        {state && <span style={NAME}>{state.name}</span>}
        {onTurn && <span style={TURN_MARK}>{t.cards.onTurn}</span>}
      </span>
      {state && <CharacterValues state={state} small={small} />}
    </span>
  );
}

// Lower case in the text, capitalised by the style, as the condition keys always showed.
const conditionTexts = (t: Texts, state: PublicCharacterState) => state.conditions.map((condition) => ({ key: condition, text: t.conditions[condition].toLowerCase() }));

const stateText = (t: Texts, state: PublicCharacterState) =>
  [state.name, hpText(t, state.hp), pool(t.pools.wp, state.wp), ...conditionTexts(t, state).map(({ text }) => text)].join(", ");

/** The badge's lines below the name. */
function CharacterValues({ state, small }: { state: PublicCharacterState; small: boolean }) {
  const t = useTexts();
  const conditions = conditionTexts(t, state);
  const inWords = [...(state.hp.current === 0 ? [t.voice.down] : []), ...conditions.map(({ text }) => text)];
  return (
    <>
      <span style={LINE}>
        <span>
          {small ? pool(t.pools.hp, state.hp) : hpText(t, state.hp)}
          <span style={HP_TRACK}>
            <span style={{ display: "block", height: "100%", width: meterWidth(state.hp), background: "currentColor" }} />
          </span>
        </span>
        <span>{pool(t.pools.wp, state.wp)}</span>
      </span>
      {small && inWords.length > 0 && <span style={{ ...ONE_LINE, wordBreak: "normal" }}>{inWords.join(", ")}</span>}
      {!small && conditions.length > 0 && (
        <span style={CONDITIONS}>
          {conditions.map(({ key, text }) => (
            <span key={key} style={CONDITION}>
              {text}
            </span>
          ))}
        </span>
      )}
    </>
  );
}

/** The HP of the user's active character in their sidebar row, as text only: one renders per user in every voice channel. The name has no room there, so only the title and the label say it. */
export function VoiceRowHp({ channelId, userId }: SlotProps) {
  const state = useVoiceState(channelId, userId);
  const { language, texts: t } = useLanguage();
  if (!state) return null;
  const description = `${state.name}, ${hpText(t, state.hp)}`;
  return (
    <span lang={language} role="img" aria-label={description} title={description} style={ROW}>
      {pool(t.pools.hp, state.hp)}
    </span>
  );
}
