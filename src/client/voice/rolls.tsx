import { ChannelType } from "@sharkord/plugin-sdk";
// Deep imports, as on the pages: the ui barrel breaks the type check.
import { createCallAction, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { Button } from "@sharkord/ui/src/components/button";
import { useId, useState, type CSSProperties } from "react";
import { CONDITION_ATTRIBUTE, isNoPush, type CharacterView, type CheckMode, type ConditionKey, type GameMasterContract, type Skill } from "../../contract";
import { marksAdvancement, type CheckOutcome } from "../../dice/check";
import type { Texts } from "../../texts";
import { useTexts } from "../language";
import { useActionErrors } from "../patch-editor";
import { SegmentedChoice, type SegmentOption } from "../sheet/controls";
import { LABEL_CLASS } from "../sheet/fields";
import { columnStyle, lineStyle, lockedStyle, mutedStyle } from "./parts";

export const CONDITIONS = Object.keys(CONDITION_ATTRIBUTE) as ConditionKey[];
const resultStyle: CSSProperties = { padding: "8px 10px", fontSize: 14 };

const callAction = createCallAction<GameMasterContract>();

/** A roll's result; `condition` is the one a push took. */
type RolledParts = { name: string; value: number; die: number; outcome: CheckOutcome; condition?: ConditionKey };
/** The trimmed name of the skill whose first roll failed: a failure may be pushed, a Demon may not. */
type FailedRoll = { name: string; outcome: "failure" | "demon" };

export type SkillRollsState = ReturnType<typeof useSkillRolls>;

/**
 * The rolls of the character shown, into the channel the user has open: the host sends that channel
 * along with every action call, so the line above the skills reads the same value.
 */
export function useSkillRolls() {
  const { run, busy, formError: error } = useActionErrors({});
  const [mode, setMode] = useState<CheckMode>();
  /** what the last roll showed, kept as its parts so it follows a change of language */
  const [rolled, setRolled] = useState<RolledParts>();
  const [failed, setFailed] = useState<FailedRoll>();
  const target = useRollTarget();
  const roll = async (skill: Skill, skillIndex: number) => {
    if (target === undefined || busy) return;
    setRolled(undefined);
    setFailed(undefined);
    const result = await run(() => callAction("roll", { kind: "skill", skillIndex, ...(mode && { mode }) }));
    if (!result) return;
    // Boon and bane depend on the moment, so the next roll starts without one.
    setMode(undefined);
    const name = skill.name.trim();
    const { value, outcome } = result;
    setRolled({ name, value, die: result.rolls[result.keptIndex]!, outcome });
    if (outcome === "failure" || outcome === "demon") setFailed({ name, outcome });
  };
  // A pushed roll cannot be pushed again, whatever it shows.
  const push = async (name: string, condition: ConditionKey) => {
    if (busy) return;
    setRolled(undefined);
    const result = await run(() => callAction("roll", { kind: "push", condition }));
    if (!result) return;
    setFailed(undefined);
    setRolled({ name, value: result.value, die: result.rolls[result.keptIndex]!, outcome: result.outcome, condition });
  };
  return { mode, setMode, rolled, failed, error, busy, target, roll, push };
}

/** "Rolled Sneaking (14): 17 · Failure": the value the server rolled against and the die it kept. */
function rolledText(t: Texts, { name, value, die, outcome, condition }: RolledParts): string {
  const what = name || t.voice.aCheck;
  const action = condition ? t.voice.pushed(what, t.conditions[condition]) : t.voice.rolled(what, value);
  return `${action}: ${die} · ${t.outcomes[outcome]}`;
}

export type RollResultProps = { conditions: CharacterView["conditions"]; rolls: SkillRollsState };

// The frame shows only around a result or an offer.
export function RollResult({ conditions, rolls }: RollResultProps) {
  const t = useTexts();
  const { rolled, failed, error, busy, push } = rolls;
  // The server has no roll to push after ROLL_NO_PUSH; any other refusal leaves the offer to try again.
  const offered = failed?.outcome === "failure" && !isNoPush(error);
  const demon = failed?.outcome === "demon";
  const shown = rolled !== undefined || offered || demon;
  return (
    <div className={shown ? "rounded-md border bg-card" : undefined} style={shown ? resultStyle : undefined}>
      {/* Always present, so a screen reader announces the first change too; the card in the chat is hidden from it. */}
      <p role="status" style={{ margin: 0 }}>
        {rolled && rolledText(t, rolled)}
        {rolled && marksAdvancement(rolled.outcome) && (
          <>
            {" · "}
            <span aria-hidden="true">◆</span> {t.view.marked}
          </>
        )}
      </p>
      {(offered || demon) && (
        <div style={{ marginTop: rolled ? 8 : 0 }}>
          {demon && <p style={mutedStyle}>{t.voice.demonNoPush}</p>}
          {offered && <PushOffer conditions={conditions} busy={busy} onPush={(condition) => void push(failed.name, condition)} />}
        </div>
      )}
    </div>
  );
}

type PushOfferProps = { conditions: CharacterView["conditions"]; busy: boolean; onPush: (condition: ConditionKey) => void };

// One button per condition still free, read against the saved conditions: one that becomes active elsewhere loses its button.
function PushOffer({ conditions, busy, onPush }: PushOfferProps) {
  const t = useTexts();
  const labelId = useId();
  const free = CONDITIONS.filter((key) => !conditions[key]);
  if (free.length === 0) return <p style={mutedStyle}>{t.voice.allConditionsActive}</p>;
  return (
    <div role="group" aria-labelledby={labelId} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span id={labelId} className={LABEL_CLASS}>
        {t.voice.pushPrompt}
      </span>
      <div style={{ ...lineStyle, gap: 6 }}>
        {/* Locked while a roll is on its way, not dimmed and never disabled, so the focus stays. */}
        {free.map((key) => (
          <Button key={key} variant="outline" size="sm" aria-disabled={busy || undefined} onClick={() => onPush(key)}>
            {t.conditions[key]}
          </Button>
        ))}
      </div>
    </div>
  );
}

type ModeValue = CheckMode | "none";

/** The boon or bane of the next roll, and where it goes. */
export function RollSetup({ rolls, targetId }: { rolls: SkillRollsState; targetId: string }) {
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
    </div>
  );
}

export const rollName = (t: Texts, { name, value }: Skill) => t.voice.rollNamed(name.trim() || t.voice.unnamedSkillLower, value);

/** What a button that rolls the skill does and when: locked without a channel (dimmed) and while a roll is on its way (not dimmed); never disabled, so the focus stays. */
export function rollProps(skill: Skill, index: number, rolls: SkillRollsState, targetId: string) {
  const noChannel = rolls.target === undefined;
  return {
    "aria-describedby": targetId,
    "aria-disabled": noChannel || rolls.busy || undefined,
    style: noChannel ? lockedStyle : undefined,
    onClick: () => void rolls.roll(skill, index),
  };
}

/** Where a roll goes, as a sentence; undefined while no channel is open (direct messages, the thread list or a plugin page). */
function useRollTarget(): string | undefined {
  const t = useTexts().voice;
  const channelId = useStoreSelector((state) => state.selectedChannelId);
  const channel = useStoreSelector((state) => state.channels.find(({ id }) => id === state.selectedChannelId));
  if (channelId === undefined) return undefined;
  if (channel === undefined) return t.rollTargetOpen;
  return channel.type === ChannelType.VOICE ? t.rollTargetVoice(channel.name) : t.rollTargetText(channel.name);
}
