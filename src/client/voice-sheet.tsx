import { ChannelType } from "@sharkord/plugin-sdk";
// Deep imports, as on the pages: the ui barrel breaks the type check.
import { createCallAction, useHotkey, useHotkeyBinding, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { Button } from "@sharkord/ui/src/components/button";
import { HotkeyInput } from "@sharkord/ui/src/components/hotkey-input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@sharkord/ui/src/components/sheet";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import {
  CONDITION_ATTRIBUTE,
  ROLL_NO_PUSH,
  type CharacterPatch,
  type CharacterView,
  type CheckMode,
  type ConditionKey,
  type GameMasterContract,
  type Pool,
  type Skill,
} from "../contract";
import { marksAdvancement, type CheckOutcome } from "../dice/check";
import { characterActions, useCharacters, type CharactersState } from "./characters-store";
import { OUTCOME_WORD } from "./dice-roll";
import { useActionErrors } from "./patch-editor";
import { CharacterSheet } from "./sheet/blocks";
import { CheckField, INPUT_CLASS, LABEL_CLASS, nativeDarkStyle, Section, SheetTiles } from "./sheet/fields";

export const HOTKEY_ID = "toggle-character-sheet";
export const HOTKEY_LABEL = "Toggle character sheet";

const CONDITIONS = Object.keys(CONDITION_ATTRIBUTE) as ConditionKey[];
// Wide enough for the sheet's left column; the voice and user bars in the sidebar stay free at 1280 px.
const sheetStyle: CSSProperties = { width: "min(480px, 100vw)", maxWidth: "none", overflowY: "auto", padding: 16 };
// The close button sits in the top right corner.
const headerStyle: CSSProperties = { padding: 0, paddingRight: 24 };
const lineStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 };
const readingStyle: CSSProperties = { minWidth: 76, fontVariantNumeric: "tabular-nums" };
const mutedStyle: CSSProperties = { color: "var(--muted-foreground)", fontSize: 14, margin: 0 };
const errorStyle: CSSProperties = { color: "var(--destructive)", fontSize: 14, margin: 0 };
const lockedStyle: CSSProperties = { opacity: 0.5 };
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const callAction = createCallAction<GameMasterContract>();
/** The button beside camera and screen share and the sheet it opens; mounted only while the user is in voice. */
export function VoiceSheet() {
  const characters = useCharacters();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const focusWasInside = useRef(false);
  const toggle = (next: boolean) => {
    if (!next) focusWasInside.current = contentRef.current?.contains(document.activeElement) ?? false;
    setOpen(next);
  };
  useHotkey({ id: HOTKEY_ID, label: HOTKEY_LABEL }, () => toggle(!open));
  // Without a SheetTrigger Radix hands the focus back to nothing. It goes to the button only from
  // inside the sheet, so a hotkey pressed while typing in the chat leaves the focus there.
  const returnFocus = (event: Event) => {
    event.preventDefault();
    if (focusWasInside.current) buttonRef.current?.focus();
  };
  return (
    <>
      <Button
        ref={buttonRef}
        variant="ghost"
        size="icon"
        className="h-8 w-8 bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground"
        aria-label="Character sheet"
        title="Character sheet"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <SheetIcon />
      </Button>
      {/* Not modal: no overlay, and the voice controls, the user bar and the chat stay usable; a click there keeps it open. */}
      <Sheet open={open} onOpenChange={toggle} modal={false}>
        <SheetContent
          ref={contentRef}
          side="right"
          close={() => toggle(false)}
          style={sheetStyle}
          onInteractOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={returnFocus}
        >
          <SheetBody {...characters} />
        </SheetContent>
      </Sheet>
    </>
  );
}

const SheetIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
    <rect x="3" y="1.75" width="10" height="12.5" rx="1.5" />
    <path d="M5.75 5.5h4.5M5.75 8h4.5M5.75 10.5h2.5" />
  </svg>
);

function SheetBody({ status, characters, error: loadError }: CharactersState) {
  const active = characters.find((character) => character.active);
  const { run, reset, busy, errors, formError } = useActionErrors(active ?? {});
  const error = formError ?? Object.values(errors)[0];
  // An error is about the character it was made for.
  useEffect(reset, [active?.id]);
  // One action at a time: a second click before the answer would send the same value again.
  const send = (work: () => Promise<unknown>) => {
    if (!busy) void run(work);
  };
  return (
    <>
      <SheetHeader style={headerStyle}>
        <SheetTitle>{active?.name ?? "Character sheet"}</SheetTitle>
        <SheetDescription>{active ? "Your active character. Quick changes are saved at once." : "Your active character opens here."}</SheetDescription>
      </SheetHeader>
      {status === "loading" && <p style={mutedStyle}>Loading your characters…</p>}
      {status === "failed" && <p style={errorStyle}>Could not load your characters: {loadError}</p>}
      {status === "ready" && (
        <CharacterChoice characters={characters} active={active} busy={busy} onPick={(id) => send(() => characterActions.setActive(id))} />
      )}
      {active && <QuickChanges character={active} busy={busy} onChange={(patch) => send(() => characterActions.update(active.id, patch))} />}
      {error && (
        <p role="alert" style={errorStyle}>
          Not saved: {error}
        </p>
      )}
      {active && (
        <>
          {/* A new key per character: its choice, error and status are about the one shown. */}
          <SkillRolls key={active.id} character={active} />
          <p style={mutedStyle}>Edit the whole sheet on the Dragonbane page.</p>
          <CharacterSheet character={active} readOnly onChange={() => {}} />
        </>
      )}
      <HotkeySetting />
    </>
  );
}

type ChoiceProps = { characters: CharacterView[]; active: CharacterView | undefined; busy: boolean; onPick: (id: string) => void };

// No active character is chosen for the user: after the active one is deleted, none is.
function CharacterChoice({ characters, active, busy, onPick }: ChoiceProps) {
  const id = useId();
  if (characters.length === 0) return <p style={{ margin: 0 }}>You have no character yet. Create one on the Dragonbane page.</p>;
  if (characters.length === 1 && active) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label htmlFor={id} className={LABEL_CLASS}>
        Active character
      </label>
      <select
        id={id}
        value={active?.id ?? ""}
        aria-disabled={busy || undefined}
        className={INPUT_CLASS}
        style={{ ...nativeDarkStyle, width: "auto" }}
        onChange={(event) => onPick(event.currentTarget.value)}
      >
        {!active && (
          <option value="" disabled>
            Choose a character
          </option>
        )}
        {characters.map((character) => (
          <option key={character.id} value={character.id}>
            {character.name}
          </option>
        ))}
      </select>
    </div>
  );
}

type QuickProps = { character: CharacterView; busy: boolean; onChange: (patch: CharacterPatch) => void };

// Each click sends one patch from the saved value; the display follows the server's answer.
function QuickChanges({ character, busy, onChange }: QuickProps) {
  const conditions = CONDITIONS.map((key) => (
    <CheckField
      path={`conditions.${key}`}
      label={capitalize(key)}
      checked={character.conditions[key]}
      onChange={() => onChange({ conditions: { [key]: !character.conditions[key] } })}
    />
  ));
  return (
    <Section title="Quick changes" props={{ character, onChange }}>
      <PoolSteps label="HP" pool={character.hp} busy={busy} onStep={(current) => onChange({ hp: { current } })} />
      <PoolSteps label="WP" pool={character.wp} busy={busy} onStep={(current) => onChange({ wp: { current } })} />
      <SheetTiles tiles={conditions} />
    </Section>
  );
}

type StepsProps = { label: string; pool: Pool; busy: boolean; onStep: (current: number) => void };

// The server refuses a value below 0 or above max, so those buttons send nothing.
function PoolSteps({ label, pool, busy, onStep }: StepsProps) {
  return (
    <div style={lineStyle}>
      <span aria-live="polite" style={readingStyle}>
        {label} {pool.current} / {pool.max}
      </span>
      <StepButton name={`${label} −1`} text="−1" blocked={pool.current <= 0} busy={busy} onClick={() => onStep(pool.current - 1)} />
      <StepButton name={`${label} +1`} text="+1" blocked={pool.current >= pool.max} busy={busy} onClick={() => onStep(pool.current + 1)} />
    </div>
  );
}

type StepButtonProps = { name: string; text: string; blocked: boolean; busy: boolean; onClick: () => void };

// aria-disabled, not disabled: a disabled button would drop the focus.
function StepButton({ name, text, blocked, busy, onClick }: StepButtonProps) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={name}
      aria-disabled={blocked || busy || undefined}
      style={blocked ? lockedStyle : undefined}
      onClick={() => blocked || onClick()}
    >
      {text}
    </Button>
  );
}

const MODE_CHOICES: [mode: CheckMode | undefined, text: string][] = [
  [undefined, "No boon or bane"],
  ["boon", "Boon"],
  ["bane", "Bane"],
];
const fieldsetStyle: CSSProperties = { border: 0, margin: 0, padding: 0, minWidth: 0, display: "flex", flexWrap: "wrap", gap: 12 };
const radioStyle: CSSProperties = { ...nativeDarkStyle, width: 16, height: 16, margin: 0 };
const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 };

/**
 * A check per skill into the channel the user has open: the host sends that channel along with
 * every action call, so the line above the buttons reads the same value.
 */
function SkillRolls({ character }: { character: CharacterView }) {
  const { run, busy, formError } = useActionErrors({});
  const error = formError;
  const [mode, setMode] = useState<CheckMode>();
  const [rolled, setRolled] = useState("");
  /** the trimmed name of the skill whose failed roll may be pushed */
  const [failed, setFailed] = useState<string>();
  const groupId = useId();
  const targetId = useId();
  const target = useRollTarget();
  const roll = async (skill: Skill, skillIndex: number) => {
    if (target === undefined || busy) return;
    setRolled("");
    setFailed(undefined);
    const result = await run(() => callAction("roll", { kind: "skill", skillIndex, ...(mode && { mode }) }));
    if (result) {
      // Boon and bane depend on the moment, so the next roll starts without one.
      setMode(undefined);
      const name = skill.name.trim();
      setRolled(rolledText(`Rolled ${name || "a check"}`, name, result.outcome));
      if (result.outcome === "failure") setFailed(name);
    }
  };
  // A pushed roll cannot be pushed again, whatever it shows.
  const push = async (name: string, condition: ConditionKey) => {
    if (busy) return;
    setRolled("");
    const result = await run(() => callAction("roll", { kind: "push", condition }));
    if (result) {
      setFailed(undefined);
      setRolled(rolledText(`Pushed ${name || "a check"}, took ${capitalize(condition)}`, name, result.outcome));
    }
  };
  return (
    <Section title="Roll a skill" props={{ character, onChange: () => {} }}>
      <p id={targetId} style={mutedStyle}>
        {target ?? "No channel is open: open a text channel to roll."}
      </p>
      <ModeChoice groupId={groupId} mode={mode} onChange={setMode} />
      <SkillRollList
        skills={character.skills}
        targetId={targetId}
        noChannel={target === undefined}
        busy={busy}
        onRoll={(skill, index) => void roll(skill, index)}
      />
      {/* The server has no roll to push after ROLL_NO_PUSH; any other refusal leaves the offer to try again. */}
      {failed !== undefined && error !== ROLL_NO_PUSH && (
        <PushOffer
          name={failed}
          conditions={character.conditions}
          targetId={targetId}
          busy={busy}
          onPush={(condition) => void push(failed, condition)}
        />
      )}
      {error && (
        <p role="alert" style={errorStyle}>
          Not rolled: {error}
        </p>
      )}
      {/* Always present, so a screen reader announces the first change too; the card in the chat is hidden from it. */}
      <p role="status" style={mutedStyle}>
        {rolled}
      </p>
    </Section>
  );
}

/** "Rolled Sneaking: Dragon. Sneaking is marked for advancement." The card's words; the mark follows the outcome as on the server. */
function rolledText(what: string, name: string, outcome: CheckOutcome): string {
  const rolled = `${what}: ${OUTCOME_WORD[outcome]}.`;
  return marksAdvancement(outcome) ? `${rolled} ${name || "The skill"} is marked for advancement.` : rolled;
}

type PushOfferProps = {
  name: string;
  conditions: CharacterView["conditions"];
  targetId: string;
  busy: boolean;
  onPush: (condition: ConditionKey) => void;
};

// The choice is read against the conditions still free, so one that becomes active elsewhere
// leaves the choice empty. No condition is chosen for the user.
function PushOffer({ name, conditions, targetId, busy, onPush }: PushOfferProps) {
  const [picked, setPicked] = useState<ConditionKey>();
  const labelId = useId();
  const selectId = useId();
  const free = CONDITIONS.filter((key) => !conditions[key]);
  if (free.length === 0) return <p style={mutedStyle}>All conditions are active, so this roll cannot be pushed.</p>;
  const condition = picked && free.includes(picked) ? picked : undefined;
  const what = name || "a check";
  return (
    <div role="group" aria-labelledby={labelId} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span id={labelId} className={LABEL_CLASS}>
        Push {what}: take a condition
      </span>
      <div style={lineStyle}>
        <label htmlFor={selectId} className={LABEL_CLASS}>
          Condition to take
        </label>
        <select
          id={selectId}
          value={condition ?? ""}
          className={INPUT_CLASS}
          style={{ ...nativeDarkStyle, width: "auto" }}
          onChange={(event) => setPicked(event.currentTarget.value as ConditionKey)}
        >
          <option value="" disabled>
            Choose a condition
          </option>
          {free.map((key) => (
            <option key={key} value={key}>
              {capitalize(key)}
            </option>
          ))}
        </select>
        {/* Locked until a condition is chosen (dimmed) and while a roll is on its way (not dimmed); never disabled, so the focus stays. */}
        <Button
          variant="outline"
          size="sm"
          aria-label={`Push ${what}`}
          aria-describedby={targetId}
          aria-disabled={!condition || busy || undefined}
          style={condition ? undefined : lockedStyle}
          onClick={() => condition && onPush(condition)}
        >
          Push
        </Button>
      </div>
    </div>
  );
}

type ModeChoiceProps = { groupId: string; mode: CheckMode | undefined; onChange: (mode: CheckMode | undefined) => void };

function ModeChoice({ groupId, mode, onChange }: ModeChoiceProps) {
  return (
    <fieldset style={fieldsetStyle}>
      <legend className={LABEL_CLASS} style={{ padding: 0, marginBottom: 8 }}>
        Next roll
      </legend>
      {MODE_CHOICES.map(([value, text]) => (
        <span key={text} style={lineStyle}>
          <input id={`${groupId}${text}`} type="radio" name={groupId} checked={mode === value} style={radioStyle} onChange={() => onChange(value)} />
          <label htmlFor={`${groupId}${text}`} className={LABEL_CLASS}>
            {text}
          </label>
        </span>
      ))}
    </fieldset>
  );
}

type SkillRollListProps = { skills: Skill[]; targetId: string; noChannel: boolean; busy: boolean; onRoll: (skill: Skill, index: number) => void };

function SkillRollList({ skills, targetId, noChannel, busy, onRoll }: SkillRollListProps) {
  if (skills.length === 0) return <p style={{ margin: 0 }}>No skills yet. Add them on the Dragonbane page.</p>;
  return (
    <ul style={listStyle}>
      {skills.map((skill, index) => {
        const name = skill.name.trim();
        return (
          <li key={index} style={lineStyle}>
            <span style={{ flex: 1 }}>
              {name || "Unnamed skill"} {skill.value}
              {skill.advancement && " · marked for advancement"}
            </span>
            {/* Locked without a channel (dimmed) and while a roll is on its way (not dimmed); never disabled, so the focus stays. */}
            <Button
              variant="outline"
              size="sm"
              aria-label={`Roll ${name || "unnamed skill"} (${skill.value})`}
              aria-describedby={targetId}
              aria-disabled={noChannel || busy || undefined}
              style={noChannel ? lockedStyle : undefined}
              onClick={() => onRoll(skill, index)}
            >
              Roll
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/** Where a roll goes, as a sentence; undefined while no channel is open (direct messages, the thread list or a plugin page). */
function useRollTarget(): string | undefined {
  const channelId = useStoreSelector((state) => state.selectedChannelId);
  const channel = useStoreSelector((state) => state.channels.find(({ id }) => id === state.selectedChannelId));
  if (channelId === undefined) return undefined;
  if (channel === undefined) return "Rolls go to: the open channel";
  return channel.type === ChannelType.VOICE ? `Rolls go to: ${channel.name} (voice chat)` : `Rolls go to: #${channel.name}`;
}

// A bound key does nothing while hotkeys are off, so the picker shows only when they are on.
function HotkeySetting() {
  const enabled = useStoreSelector((store) => store.hotkeysEnabled);
  if (!enabled) return <p style={mutedStyle}>Turn on hotkeys in your settings to bind a key to this sheet.</p>;
  return <HotkeyField />;
}

function HotkeyField() {
  const labelId = useId();
  const binding = useHotkeyBinding(HOTKEY_ID);
  return (
    <div role="group" aria-labelledby={labelId} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span id={labelId} className={LABEL_CLASS}>
        Hotkey: {HOTKEY_LABEL}
      </span>
      <HotkeyInput {...binding} />
    </div>
  );
}
