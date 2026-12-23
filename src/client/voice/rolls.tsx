import { ChannelType } from "@sharkord/plugin-sdk";
// Deep imports, as on the pages: the ui barrel breaks the type check.
import { createCallAction, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { Button } from "@sharkord/ui/src/components/button";
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ATTRIBUTE_CONDITION, CONDITION_ATTRIBUTE, isNoPush, isNotLast, type AttributeKey, type CharacterView, type CheckMode, type ConditionKey, type GameMasterContract, type RestResult, type RolledValue, type RollPayload, type Skill, type TakenBack, type Undoable } from "../../contract";
import { deathRollsDecided, marksAdvancement, type CheckOutcome, type CheckResult } from "../../dice/check";
import { shownNotation } from "../../dice/damage";
import type { RollResult as DiceResult } from "../../dice/dice";
import { gainsText, type RestRequest } from "../../dice/rest";
import type { Language, Texts } from "../../texts";
import { errorMessage } from "../character-list";
import { useLanguage, useTexts } from "../language";
import { useActionErrors } from "../patch-editor";
import { cardTitle } from "../sheet/card";
import { SegmentedChoice, type SegmentOption } from "../sheet/controls";
import { LABEL_CLASS } from "../sheet/fields";
import { columnStyle, lockedStyle, mutedStyle } from "./parts";
import { useWeaponSkills } from "./weapon-skills";

export const CONDITIONS = Object.keys(CONDITION_ATTRIBUTE) as ConditionKey[];
const deathRollStyle: CSSProperties = { width: "100%", justifyContent: "space-between", fontVariantNumeric: "tabular-nums" };
// Two of its lines fit into a row of 32 px, so a long condition breaks beside a long name and no row grows.
const baneStyle: CSSProperties = { color: "var(--muted-foreground)", fontSize: 12, lineHeight: "14px", fontWeight: 400, whiteSpace: "normal" };
/**
 * The right side of a row that rolls, bane and value. It takes the room the name leaves, down to a bane on two lines:
 * growing from 0, it never shrinks a name that fits beside that; a longer one of the player's own ends in "…".
 */
export const rowEndStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6, flex: "1 1 0" };
export const rowBaneStyle: CSSProperties = { minWidth: 88, textAlign: "right" };
/** The result and the button beside it; the offer to push takes the whole width below. */
const resultStyle: CSSProperties = { padding: "8px 10px", fontSize: 14, display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "start", columnGap: 8 };
/** Six conditions in two rows at every width, as switches and as the offer to push. */
export const conditionGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 };
const pushButtonStyle: CSSProperties = { padding: "0 4px" };
// Keeps the German sentence on one line on a phone, so the buttons below stay in the result's place.
const pushPromptStyle: CSSProperties = { fontSize: 13 };
// Reaches into the frame's padding, so the line is as high with the button as without it.
const takeBackStyle: CSSProperties = { height: 28, padding: "0 8px", margin: "-4px -4px -3px 0" };

const callAction = createCallAction<GameMasterContract>();

/** A check's result; `condition` is the one a push took and `failed` the check it rolled again. */
type RolledCheck = { name: string; value: number; die: number; outcome: CheckOutcome; condition?: ConditionKey; failed?: FailedRoll };
/** The result of a damage roll with the weapon `weapon`. */
type RolledDamage = { weapon: string; notation: string; total: number };
/** The result of a death roll: no skill's, so nothing to push or to mark. */
type RolledDeathRoll = { deathRoll: { value: number; die: number; outcome: CheckOutcome } };
/** What a rest gave. */
type TakenRest = { rested: RestResult };
type Rolled = RolledCheck | RolledDamage | RolledDeathRoll | TakenRest;
/** `rollId` takes it back; a check that stands again after its push was taken back has none. */
type ShownRoll = Rolled & { rollId?: string };
/** A roll taken back, with what the server could not undo. */
type UndoneRoll = TakenBack & { rolled: Rolled };
/** A skill's first roll that failed: a failure may be pushed, a Demon may not. */
type FailedRoll = RolledCheck & { outcome: "failure" | "demon" };

/** The roll action's answer to a skill roll, a push or a death roll, to a damage roll and to a rest. */
const callCheck = (payload: Extract<RollPayload, { kind: "skill" | "push" | "deathRoll" }>) => callAction("roll", payload) as Promise<Undoable<CheckResult>>;
const callDamage = (payload: Extract<RollPayload, { kind: "damage" }>) => callAction("roll", payload) as Promise<Undoable<DiceResult>>;
const callRest = (request: RestRequest) => callAction("roll", { kind: "rest", ...request }) as Promise<Undoable<RestResult>>;
const callTakeBack = (rollId: string) => callAction("roll", { kind: "takeBack", rollId }) as Promise<TakenBack>;

/** The host's refusal for a player without the right to roll, in English only and without a code. Reworded there, it shows as the host sends it. */
const HOST_REFUSAL = "This action is not available.";
/** Why a roll, a rest or taking one back was refused, as the server says it; the host's own refusal in the sheet's language. */
export const rollErrorText = (t: Texts, error: string, refused: Refused) => t.voice[refused](error === HOST_REFUSAL ? t.voice.noRollRight : error);
/** What the error is about, by the text that says so. */
type Refused = "notRolled" | "notTakenBack";

export type SkillRollsState = ReturnType<typeof useSkillRolls>;

/**
 * The rolls of the character shown, into the channel the user has open: the host sends that channel
 * along with every action call, so the line above the skills reads the same value.
 */
export function useSkillRolls(characterId: string) {
  const { run: runAction, busy, formError: error } = useActionErrors({});
  const [refused, setRefused] = useState<Refused>("notRolled");
  const [mode, setMode] = useState<CheckMode>();
  /** what the last roll showed, kept as its parts so it follows a change of language */
  const [rolled, setRolled] = useState<ShownRoll>();
  /** the last roll once it is taken back, until the next one */
  const [undone, setUndone] = useState<UndoneRoll>();
  /** the server keeps a failed roll until the next one reaches the channel, so a refused roll leaves it here too */
  const [failed, setFailed] = useState<FailedRoll>();
  const target = useRollTarget();
  const weaponSkills = useWeaponSkills(characterId);
  // Named as it fails: an earlier error stays until then and keeps its own words.
  const run = <T,>(work: () => Promise<T>, about: Refused = "notRolled") =>
    runAction(() =>
      work().catch((error: unknown) => {
        setRefused(about);
        throw error;
      }),
    );
  const clearResult = () => {
    setRolled(undefined);
    setUndone(undefined);
  };
  const roll = async (skill: Skill, skillIndex: number) => {
    if (target === undefined || busy) return;
    clearResult();
    const result = await run(() => callCheck({ kind: "skill", skillIndex, ...(mode && { mode }) }));
    if (!result) return;
    // Boon and bane depend on the moment, so the next roll starts without one.
    setMode(undefined);
    const name = skill.name.trim();
    const { value, outcome } = result;
    const check = { name, value, die: result.rolls[result.keptIndex]! };
    setRolled({ ...check, outcome, rollId: result.rollId });
    setFailed(outcome === "failure" || outcome === "demon" ? { ...check, outcome } : undefined);
  };
  // After ROLL_NO_PUSH the server has no roll to push; any other refusal leaves the offer to try again.
  const forgetLostRoll = (error: unknown): never => {
    if (isNoPush(errorMessage(error))) setFailed(undefined);
    throw error;
  };
  // A pushed roll cannot be pushed again, whatever it shows.
  const push = async (failed: FailedRoll, condition: ConditionKey) => {
    if (busy) return;
    clearResult();
    const result = await run(() => callCheck({ kind: "push", condition }).catch(forgetLostRoll));
    if (!result) return;
    setFailed(undefined);
    setRolled({ name: failed.name, value: result.value, die: result.rolls[result.keptIndex]!, outcome: result.outcome, condition, failed, rollId: result.rollId });
  };
  // Boon and bane are not for damage, so a chosen one stays for the next check.
  const rollDamage = async (weaponName: string, weaponIndex: number, skillIndex?: number) => {
    if (target === undefined || busy) return;
    clearResult();
    const result = await run(() => callDamage({ kind: "damage", weaponIndex, weaponName, ...(skillIndex !== undefined && { skillIndex }) }));
    if (!result) return;
    setFailed(undefined);
    setRolled({ weapon: weaponName, notation: result.notation, total: result.total, rollId: result.rollId });
  };
  const rollDeathRoll = async () => {
    if (target === undefined || busy) return;
    clearResult();
    const result = await run(() => callCheck({ kind: "deathRoll", ...(mode && { mode }) }));
    if (!result) return;
    setMode(undefined);
    setFailed(undefined);
    setRolled({ deathRoll: { value: result.value, die: result.rolls[result.keptIndex]!, outcome: result.outcome }, rollId: result.rollId });
  };
  /** resolves to what the rest gave, or to nothing when it was refused */
  const rest = async (request: RestRequest) => {
    if (target === undefined || busy) return undefined;
    clearResult();
    const rested = await run(() => callRest(request));
    if (!rested) return undefined;
    setFailed(undefined);
    setRolled({ rested, rollId: rested.rollId });
    return rested;
  };
  // After ROLL_NOT_LAST there is nothing more to take back; any other refusal leaves the button to try again.
  const forgetOldRoll = (error: unknown): never => {
    if (isNotLast(errorMessage(error))) setRolled((shown) => shown && { ...shown, rollId: undefined });
    throw error;
  };
  /** Needs no open channel: the message is changed where it is. A push leaves the failed check it rolled again, to push with another condition. */
  const takeBack = async () => {
    if (busy || !rolled?.rollId) return;
    const { rollId } = rolled;
    const answer = await run(() => callTakeBack(rollId).catch(forgetOldRoll), "notTakenBack");
    if (!answer) return;
    const stands = "failed" in rolled ? rolled.failed : undefined;
    setUndone({ ...answer, rolled });
    setRolled(stands);
    setFailed(stands);
  };
  return { mode, setMode, rolled, undone, failed, error, refused, busy, target, roll, push, rollDamage, rollDeathRoll, rest, takeBack, weaponSkills };
}

/** "Rolled Sneaking (14): 17 · Failure": the value the server rolled against and the die it kept. */
function checkText(t: Texts, { name, value, die, outcome, condition }: RolledCheck): string {
  const what = name || t.voice.aCheck;
  const action = condition ? t.voice.pushed(what, t.conditions[condition]) : t.voice.rolled(what, value);
  return `${action}: ${die} · ${t.outcomes[outcome]}`;
}

/** "Damage Broadsword: 11 (2d8 + d4)". */
const damageText = (t: Texts, language: Language, { weapon, notation, total }: RolledDamage) =>
  t.voice.damageRolled(cardTitle(t, "weapon", weapon), total, shownNotation(notation, language));

const conText = (t: Texts, value: number) => `${t.attributes.CON} ${value}`;

/** "Rolled a death roll (CON 14): 1 · Dragon · counts as two successes". */
function deathRollText(t: Texts, { deathRoll: { value, die, outcome } }: RolledDeathRoll): string {
  const text = `${t.deathRolls.rolled(conText(t, value))}: ${die} · ${t.outcomes[outcome]}`;
  return outcome === "dragon" || outcome === "demon" ? `${text} · ${t.deathRolls.double[outcome]}` : text;
}

/** "Stretch rest: +4 HP, +2 WP, no longer scared"; it is saved even if the channel did not hear of it. */
const restText = (t: Texts, { rested }: TakenRest) => `${t.rest.kinds[rested.rest]}: ${gainsText(t, rested)}${rested.posted ? "" : `. ${t.rest.notPosted}`}`;

function resultText(t: Texts, language: Language, rolled: Rolled): string {
  if ("deathRoll" in rolled) return deathRollText(t, rolled);
  if ("rested" in rolled) return restText(t, rolled);
  return "weapon" in rolled ? damageText(t, language, rolled) : checkText(t, rolled);
}

function valueName(t: Texts, value: RolledValue): string {
  if (typeof value === "object") return t.voice.advancementOf(value.advancement.trim() || t.voice.unnamedSkillLower);
  if (value === "hp" || value === "wp") return t.pools[value];
  if (value === "successes" || value === "failures") return t.deathRolls.count[value];
  return t.conditions[value];
}

/** "Taken back: Rolled Sneaking (14): 1 · Dragon", then what stayed as it is; after a push only that, as the check itself follows. */
function undoneTexts(t: Texts, language: Language, { rolled, kept, marked }: UndoneRoll): string[] {
  const texts = ["condition" in rolled ? t.voice.pushTakenBack : `${t.voice.takenBack} ${resultText(t, language, rolled)}`];
  if (kept.length > 0) texts.push(t.voice.keptValues(kept.map((value) => valueName(t, value)).join(", ")));
  if (!marked) texts.push(t.voice.notMarked);
  return texts;
}

export type RollResultProps = { conditions: CharacterView["conditions"]; rolls: SkillRollsState };

// The frame shows only around a result or an offer.
export function RollResult({ conditions, rolls }: RollResultProps) {
  const { language, texts: t } = useLanguage();
  const { rolled, undone, failed, busy, push, takeBack } = rolls;
  const statusId = useId();
  const offered = failed?.outcome === "failure";
  // Says something about the result, so it goes with it.
  const demon = rolled !== undefined && failed?.outcome === "demon";
  const shown = rolled !== undefined || undone !== undefined || offered;
  return (
    <div className={shown ? "rounded-md border bg-card" : undefined} style={shown ? resultStyle : undefined}>
      {/* Always present, so a screen reader announces the first change too; the card in the chat is hidden from it. */}
      <p id={statusId} role="status" style={{ margin: 0 }}>
        {undone && undoneTexts(t, language, undone).map((text) => <Line key={text}>{text}</Line>)}
        {rolled && resultText(t, language, rolled)}
        {rolled && "outcome" in rolled && marksAdvancement(rolled.outcome) && (
          <>
            {" · "}
            <span aria-hidden="true">◆</span> {t.view.marked}
          </>
        )}
      </p>
      {rolled?.rollId && (
        <Button variant="outline" size="sm" aria-describedby={statusId} aria-disabled={busy || undefined} style={takeBackStyle} onKeyDown={ignoreRepeat} onClick={() => void takeBack()}>
          {t.voice.takeBack}
        </Button>
      )}
      {(offered || demon) && (
        <div style={{ marginTop: rolled ? 8 : 0, gridColumn: "1 / -1" }}>
          {demon && <p style={mutedStyle}>{t.voice.demonNoPush}</p>}
          {offered && <PushOffer conditions={conditions} busy={busy} onPush={(condition) => void push(failed, condition)} />}
        </div>
      )}
    </div>
  );
}

/** The space keeps two sentences apart for a screen reader too. */
const Line = ({ children }: { children: ReactNode }) => <span style={{ display: "block" }}>{children} </span>;

type PushOfferProps = { conditions: CharacterView["conditions"]; busy: boolean; onPush: (condition: ConditionKey) => void };

// One button per condition still free, read against the saved conditions: one that becomes active elsewhere loses its button.
function PushOffer({ conditions, busy, onPush }: PushOfferProps) {
  const t = useTexts();
  const labelId = useId();
  const free = CONDITIONS.filter((key) => !conditions[key]);
  if (free.length === 0) return <p style={mutedStyle}>{t.voice.allConditionsActive}</p>;
  return (
    <div role="group" aria-labelledby={labelId} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span id={labelId} className={LABEL_CLASS} style={pushPromptStyle}>
        {t.voice.pushPrompt}
      </span>
      <div style={conditionGridStyle}>
        {/* Locked while a roll is on its way, not dimmed and never disabled, so the focus stays. */}
        {free.map((key) => (
          <Button key={key} variant="outline" size="sm" aria-disabled={busy || undefined} style={pushButtonStyle} onClick={() => onPush(key)}>
            {t.conditions[key]}
          </Button>
        ))}
      </div>
    </div>
  );
}

type ModeValue = CheckMode | "none";

type RollSetupProps = { character: CharacterView; rolls: SkillRollsState; targetId: string };

/** The boon or bane of the next roll, where it goes, and at 0 HP the death roll. */
export function RollSetup({ character, rolls, targetId }: RollSetupProps) {
  const t = useTexts().voice;
  const labelId = useId();
  const options: SegmentOption<ModeValue>[] = [
    { value: "none", label: t.noMode },
    { value: "boon", label: t.boon },
    { value: "bane", label: t.bane },
  ];
  return (
    <div style={columnStyle}>
      {/* The options say it to the eye; its line goes to one more row below. */}
      <span id={labelId} className="sr-only">
        {t.nextRoll}
      </span>
      <SegmentedChoice
        options={options}
        value={rolls.mode ?? "none"}
        labelledBy={labelId}
        onChange={(mode) => rolls.setMode(mode === "none" ? undefined : mode)}
      />
      <p id={targetId} style={mutedStyle}>
        {rolls.target ?? t.noChannel}
      </p>
      {character.hp.current === 0 && <DeathRollButton character={character} rolls={rolls} targetId={targetId} />}
    </div>
  );
}

type Bane = { id: string; text: string };

/** The bane that a roll of `attribute` gets from its condition, while the saved character has that; the server adds it by the same pairs. */
export function useBane(conditions: CharacterView["conditions"], attribute: AttributeKey | undefined): Bane | undefined {
  const t = useTexts();
  const id = useId();
  const condition = attribute && ATTRIBUTE_CONDITION[attribute];
  return condition && conditions[condition] ? { id, text: t.voice.baneFrom(t.conditions[condition]) } : undefined;
}

/** Says so before the click, on or beside the button that rolls; the button names it in `describedBy`. */
export function BaneHint({ bane, style }: { bane: Bane | undefined; style?: CSSProperties }) {
  if (!bane) return null;
  return (
    <span id={bane.id} style={{ ...baneStyle, ...style }}>
      {bane.text}
    </span>
  );
}

/** The parts of a button's description that are there, read in this order. */
export const describedBy = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(" ");

/** Rolls against CON; the server counts the outcome, and the circles above show it. Locked once a count is full. */
function DeathRollButton({ character, rolls, targetId }: RollSetupProps) {
  const t = useTexts();
  const button = useRef<HTMLButtonElement>(null);
  // HP above 0 takes the button away, also from under the focus; the choice of the next roll before it takes it over.
  useLayoutEffect(() => {
    const row = button.current;
    return () => {
      if (row && row === document.activeElement) row.parentElement?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    };
  }, []);
  const decided = deathRollsDecided(character.deathRolls);
  const against = decided ? t.deathRolls.decided : conText(t, character.attributes.CON);
  const { style, ...lock } = lockProps(rolls, targetId);
  const conBane = useBane(character.conditions, "CON");
  const bane = decided ? undefined : conBane;
  return (
    <Button
      ref={button}
      variant="outline"
      size="sm"
      aria-label={t.deathRolls.roll(against)}
      {...lock}
      aria-describedby={describedBy(targetId, bane?.id)}
      aria-disabled={decided || lock["aria-disabled"]}
      style={{ ...deathRollStyle, ...(decided ? lockedStyle : style) }}
      // Each roll counts, so the second click of a double click does not roll again.
      onClick={({ detail }) => decided || detail > 1 || void rolls.rollDeathRoll()}
    >
      <span>{t.deathRolls.row}</span>
      <span style={rowEndStyle}>
        <BaneHint bane={bane} style={rowBaneStyle} />
        <span>{against}</span>
      </span>
    </Button>
  );
}

export const rollName = (t: Texts, { name, value }: Skill) => t.voice.rollNamed(name.trim() || t.voice.unnamedSkillLower, value);

// A held Enter clicks again with every repeat of the key, and the answer is often there before the next one: each would roll and post.
export const ignoreRepeat = (event: KeyboardEvent) => {
  if (event.repeat) event.preventDefault();
};

/** What every button that rolls has: a held key rolls once. When it is locked: without a channel (dimmed) and while a roll is on its way (not dimmed); never disabled, so the focus stays. */
export function lockProps(rolls: SkillRollsState, targetId: string) {
  const noChannel = rolls.target === undefined;
  return {
    "aria-describedby": targetId,
    "aria-disabled": noChannel || rolls.busy || undefined,
    style: noChannel ? lockedStyle : undefined,
    onKeyDown: ignoreRepeat,
  };
}

/** What a button that rolls the skill does and when. */
export const rollProps = (skill: Skill, index: number, rolls: SkillRollsState, targetId: string) => ({
  ...lockProps(rolls, targetId),
  onClick: () => void rolls.roll(skill, index),
});

/** Where a roll goes, as a sentence; undefined while no channel is open (direct messages, the thread list or a plugin page). */
function useRollTarget(): string | undefined {
  const t = useTexts().voice;
  const channelId = useStoreSelector((state) => state.selectedChannelId);
  const channel = useStoreSelector((state) => state.channels.find(({ id }) => id === state.selectedChannelId));
  if (channelId === undefined) return undefined;
  if (channel === undefined) return t.rollTargetOpen;
  return channel.type === ChannelType.VOICE ? t.rollTargetVoice(channel.name) : t.rollTargetText(channel.name);
}
