import { ChannelType } from "@sharkord/plugin-sdk";
// Deep imports, as on the pages: the ui barrel breaks the type check.
import { createCallAction, useHotkey, useHotkeyBinding, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { Button } from "@sharkord/ui/src/components/button";
import { HotkeyInput } from "@sharkord/ui/src/components/hotkey-input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@sharkord/ui/src/components/sheet";
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import {
  CONDITION_ATTRIBUTE,
  isNoPush,
  type CharacterPatch,
  type CharacterView,
  type CheckMode,
  type ConditionKey,
  type GameMasterContract,
  type Pool,
  type Skill,
} from "../contract";
import { marksAdvancement, type CheckOutcome } from "../dice/check";
import type { Texts } from "../texts";
import { characterActions, useCharacters, type CharactersState } from "./characters-store";
import { useLanguage, useTexts } from "./language";
import { useActionErrors } from "./patch-editor";
import { CharacterSheet } from "./sheet/blocks";
import { commitPool, Meter, ToggleButton } from "./sheet/controls";
import { INPUT_CLASS, LABEL_CLASS, nativeDarkStyle, Section } from "./sheet/fields";

export const HOTKEY_ID = "toggle-character-sheet";

const CONDITIONS = Object.keys(CONDITION_ATTRIBUTE) as ConditionKey[];
const SHEET_PADDING = 16;
// Wide enough for the sheet's left column; the voice and user bars in the sidebar stay free at 1280 px.
const sheetStyle: CSSProperties = { width: "min(480px, 100vw)", maxWidth: "none", overflowY: "auto", padding: SHEET_PADDING };
// The close button sits in the top right corner.
const headerStyle: CSSProperties = { padding: 0, paddingRight: 24 };
const lineStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 };
const mutedStyle: CSSProperties = { color: "var(--muted-foreground)", fontSize: 14, margin: 0 };
const errorStyle: CSSProperties = { color: "var(--destructive)", fontSize: 14, margin: 0 };
const lockedStyle: CSSProperties = { opacity: 0.5 };
// Stays at the top of the scrolling sheet and reaches both of its edges; on a low window it scrolls in itself, so the list below stays reachable.
const valueFieldStyle: CSSProperties = {
  position: "sticky",
  // A sticky part stops at the scrolling sheet's padding, where the rows below would show above it; this takes it to the edge.
  top: -SHEET_PADDING,
  zIndex: 1,
  margin: `0 -${SHEET_PADDING}px`,
  padding: `4px ${SHEET_PADDING}px 12px`,
  background: "var(--background)",
  borderBottom: "1px solid var(--border)",
  display: "flex",
  flexDirection: "column",
  gap: 10,
  maxHeight: "60vh",
  overflowY: "auto",
  // The sheet is a flex column: a part that scrolls in itself would otherwise shrink to nothing once the sheet is full.
  flexShrink: 0,
};
const conditionGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 };
const poolInputStyle: CSSProperties = { ...nativeDarkStyle, width: "4.25rem", textAlign: "center", fontVariantNumeric: "tabular-nums" };
const resultStyle: CSSProperties = { padding: "8px 10px", fontSize: 14 };
/** On a pool field whose typed text differs from the saved value. */
const DRAFT_ATTRIBUTE = "data-draft";

const callAction = createCallAction<GameMasterContract>();
// Radix closes the sheet on Escape before a field sees the key; over a typed pool value the key only takes that value back.
const keepOpenOverDraft = (event: Event) => {
  if (document.activeElement?.hasAttribute(DRAFT_ATTRIBUTE)) event.preventDefault();
};

/** The button beside camera and screen share and the sheet it opens; mounted only while the user is in voice. */
export function VoiceSheet() {
  const characters = useCharacters();
  const { language, texts: t } = useLanguage();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const focusWasInside = useRef(false);
  const toggle = (next: boolean) => {
    if (!next) focusWasInside.current = contentRef.current?.contains(document.activeElement) ?? false;
    setOpen(next);
  };
  useHotkey({ id: HOTKEY_ID, label: t.voice.hotkeyLabel }, () => toggle(!open));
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
        lang={language}
        variant="ghost"
        size="icon"
        className="h-8 w-8 bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground"
        aria-label={t.common.characterSheet}
        title={t.common.characterSheet}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <SheetIcon />
      </Button>
      {/* Not modal: no overlay, and the voice controls, the user bar and the chat stay usable; a click there keeps it open.
          The host draws it outside the button's place, so it carries the language itself. */}
      <Sheet open={open} onOpenChange={toggle} modal={false}>
        <SheetContent
          ref={contentRef}
          lang={language}
          side="right"
          close={() => toggle(false)}
          style={sheetStyle}
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={keepOpenOverDraft}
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
  const t = useTexts();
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
        <SheetTitle>{active?.name ?? t.common.characterSheet}</SheetTitle>
        <SheetDescription>{active ? t.voice.activeIntro : t.voice.noActiveIntro}</SheetDescription>
      </SheetHeader>
      {status === "loading" && <p style={mutedStyle}>{t.common.loadingCharacters}</p>}
      {status === "failed" && <p style={errorStyle}>{t.common.loadFailed(loadError ?? "")}</p>}
      {status === "ready" && (
        <CharacterChoice characters={characters} active={active} busy={busy} onPick={(id) => send(() => characterActions.setActive(id))} />
      )}
      {/* A new key per character: its typed values, rolls, error and status are about the one shown. */}
      {active && (
        <ActiveCharacter
          key={active.id}
          character={active}
          busy={busy}
          saveError={error}
          onChange={(patch) => send(() => characterActions.update(active.id, patch))}
          onSet={(patch) => run(() => characterActions.update(active.id, patch))}
        />
      )}
      {!active && <SaveError error={error} />}
      <HotkeySetting />
    </>
  );
}

// The server's message as it came, behind the client's own prefix.
function SaveError({ error }: { error: string | undefined }) {
  const t = useTexts();
  if (!error) return null;
  return (
    <p role="alert" style={errorStyle}>
      {t.common.notSaved(error)}
    </p>
  );
}

type ActiveProps = {
  character: CharacterView;
  busy: boolean;
  saveError: string | undefined;
  /** one step from the saved value; sends nothing while another change is on its way */
  onChange: (patch: CharacterPatch) => void;
  /** a fixed value, so it is sent whatever else is on its way: sending it twice changes nothing, and the server keeps the order */
  onSet: (patch: CharacterPatch) => Promise<unknown>;
};

function ActiveCharacter({ character, ...changes }: ActiveProps) {
  const t = useTexts();
  const rolls = useSkillRolls();
  return (
    <>
      <ValueField character={character} rolls={rolls} {...changes} />
      <SkillRolls character={character} rolls={rolls} />
      <p style={mutedStyle}>{t.voice.editOnPage}</p>
      <CharacterSheet character={character} readOnly onChange={() => {}} />
    </>
  );
}

type ChoiceProps = { characters: CharacterView[]; active: CharacterView | undefined; busy: boolean; onPick: (id: string) => void };

// No active character is chosen for the user: after the active one is deleted, none is.
function CharacterChoice({ characters, active, busy, onPick }: ChoiceProps) {
  const id = useId();
  const t = useTexts().voice;
  if (characters.length === 0) return <p style={{ margin: 0 }}>{t.noCharacter}</p>;
  if (characters.length === 1 && active) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label htmlFor={id} className={LABEL_CLASS}>
        {t.activeCharacter}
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
            {t.chooseCharacter}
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

type ValueFieldProps = ActiveProps & { rolls: SkillRollsState };

// Each change sends one patch from the saved value; the display follows the server's answer.
function ValueField({ character, busy, saveError, rolls, onChange, onSet }: ValueFieldProps) {
  const t = useTexts();
  const headingId = useId();
  const field = useScrollPaddingOfParent();
  return (
    <section ref={field} aria-labelledby={headingId} style={valueFieldStyle}>
      <h2 id={headingId} className="sr-only">
        {t.voice.quickChanges}
      </h2>
      <PoolRow
        label={t.pools.hp}
        meterLabel={t.view.hitPoints}
        pool={character.hp}
        busy={busy}
        onStep={(current) => onChange({ hp: { current } })}
        onSet={(current) => onSet({ hp: { current } })}
      />
      <PoolRow
        label={t.pools.wp}
        meterLabel={t.view.willpowerPoints}
        pool={character.wp}
        busy={busy}
        onStep={(current) => onChange({ wp: { current } })}
        onSet={(current) => onSet({ wp: { current } })}
      />
      <ConditionToggles conditions={character.conditions} busy={busy} onChange={onChange} />
      <RollResult conditions={character.conditions} rolls={rolls} />
      <SaveError error={saveError} />
      {/* the server's message as it came, behind the client's own prefix */}
      {rolls.error && (
        <p role="alert" style={errorStyle}>
          {t.voice.notRolled(rolls.error)}
        </p>
      )}
    </section>
  );
}

type ConditionTogglesProps = { conditions: CharacterView["conditions"]; busy: boolean; onChange: (patch: CharacterPatch) => void };

function ConditionToggles({ conditions, busy, onChange }: ConditionTogglesProps) {
  const t = useTexts();
  return (
    <div style={conditionGridStyle}>
      {CONDITIONS.map((key) => (
        <ToggleButton key={key} pressed={conditions[key]} busy={busy} onClick={() => onChange({ conditions: { [key]: !conditions[key] } })}>
          {t.conditions[key]}
        </ToggleButton>
      ))}
    </div>
  );
}

/** Keeps the scrolling parent's scroll padding at the element's height, so a row focused below it is not scrolled under it. */
function useScrollPaddingOfParent() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = ref.current;
    const scroller = element?.parentElement;
    if (!element || !scroller) return;
    const observer = new ResizeObserver(() => {
      scroller.style.scrollPaddingTop = `${element.offsetHeight}px`;
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      scroller.style.scrollPaddingTop = "";
    };
  }, []);
  return ref;
}

type PoolRowProps = {
  label: string;
  meterLabel: string;
  pool: Pool;
  busy: boolean;
  onStep: (current: number) => void;
  onSet: (current: number) => Promise<unknown>;
};

// The server refuses a value below 0 or above max, so those buttons send nothing.
function PoolRow({ label, meterLabel, pool, busy, onStep, onSet }: PoolRowProps) {
  const id = useId();
  return (
    <>
      <div style={lineStyle}>
        <label htmlFor={id} className={LABEL_CLASS} style={{ minWidth: 28 }}>
          {label}
        </label>
        <StepButton name={`${label} −1`} text="−1" blocked={pool.current <= 0} busy={busy} onClick={() => onStep(pool.current - 1)} />
        <PoolInput id={id} pool={pool} onSet={onSet} />
        <span style={mutedStyle}>/ {pool.max}</span>
        <StepButton name={`${label} +1`} text="+1" blocked={pool.current >= pool.max} busy={busy} onClick={() => onStep(pool.current + 1)} />
        <span aria-live="polite" className="sr-only">
          {label} {pool.current} / {pool.max}
        </span>
      </div>
      <Meter label={meterLabel} pool={pool} />
    </>
  );
}

/**
 * The pool's current value to type over. A typed text is a draft that Enter or leaving the field sets and
 * Escape takes back; without one the field shows the saved value, so a change from elsewhere shows at once.
 */
function PoolInput({ id, pool, onSet }: { id: string; pool: Pool; onSet: (current: number) => Promise<unknown> }) {
  const [draft, setDraft] = useState<string>();
  /** a value on its way, shown until its answer or a change of the saved value it was sent over */
  const [sent, setSent] = useState<{ value: number; over: number }>();
  // The draft ends here, so the blur that follows Enter finds none and sends nothing.
  const commit = () => {
    if (draft === undefined) return;
    setDraft(undefined);
    const value = commitPool(draft, pool.current, pool.max);
    if (value === undefined) return;
    setSent({ value, over: pool.current });
    void onSet(value).finally(() => setSent(undefined));
  };
  const shown = sent?.over === pool.current ? sent.value : pool.current;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") commit();
    if (event.key === "Escape") setDraft(undefined);
  };
  const differs = draft !== undefined && draft !== String(pool.current);
  return (
    <input
      id={id}
      type="number"
      min={0}
      max={pool.max}
      value={draft ?? shown}
      className={INPUT_CLASS}
      style={poolInputStyle}
      {...(differs && { [DRAFT_ATTRIBUTE]: "" })}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      // A focused number field steps its value on the wheel; without the focus the wheel scrolls the sheet.
      onWheel={(event) => event.currentTarget.blur()}
    />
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

const MODES: (CheckMode | undefined)[] = [undefined, "boon", "bane"];
const fieldsetStyle: CSSProperties = { border: 0, margin: 0, padding: 0, minWidth: 0, display: "flex", flexWrap: "wrap", gap: 12 };
const radioStyle: CSSProperties = { ...nativeDarkStyle, width: 16, height: 16, margin: 0 };
const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 };

/** A roll's result; `condition` is the one a push took. */
type RolledParts = { name: string; value: number; die: number; outcome: CheckOutcome; condition?: ConditionKey };
/** The trimmed name of the skill whose first roll failed: a failure may be pushed, a Demon may not. */
type FailedRoll = { name: string; outcome: "failure" | "demon" };

type SkillRollsState = ReturnType<typeof useSkillRolls>;

/**
 * The rolls of the character shown, into the channel the user has open: the host sends that channel
 * along with every action call, so the line above the skills reads the same value.
 */
function useSkillRolls() {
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

function SkillRolls({ character, rolls }: { character: CharacterView; rolls: SkillRollsState }) {
  const t = useTexts();
  const groupId = useId();
  const targetId = useId();
  return (
    <Section title={t.voice.rollSkill} props={{ character, onChange: () => {} }}>
      <p id={targetId} style={mutedStyle}>
        {rolls.target ?? t.voice.noChannel}
      </p>
      <ModeChoice groupId={groupId} mode={rolls.mode} onChange={rolls.setMode} />
      <SkillRollList
        skills={character.skills}
        targetId={targetId}
        noChannel={rolls.target === undefined}
        busy={rolls.busy}
        onRoll={(skill, index) => void rolls.roll(skill, index)}
      />
    </Section>
  );
}

/** "Rolled Sneaking (14): 17 · Failure": the value the server rolled against and the die it kept. */
function rolledText(t: Texts, { name, value, die, outcome, condition }: RolledParts): string {
  const what = name || t.voice.aCheck;
  const action = condition ? t.voice.pushed(what, t.conditions[condition]) : t.voice.rolled(what, value);
  return `${action}: ${die} · ${t.outcomes[outcome]}`;
}

type RollResultProps = { conditions: CharacterView["conditions"]; rolls: SkillRollsState };

// The frame shows only around a result or an offer.
function RollResult({ conditions, rolls }: RollResultProps) {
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

type ModeChoiceProps = { groupId: string; mode: CheckMode | undefined; onChange: (mode: CheckMode | undefined) => void };

function ModeChoice({ groupId, mode, onChange }: ModeChoiceProps) {
  const t = useTexts().voice;
  return (
    <fieldset style={fieldsetStyle}>
      <legend className={LABEL_CLASS} style={{ padding: 0, marginBottom: 8 }}>
        {t.nextRoll}
      </legend>
      {MODES.map((value) => {
        const id = `${groupId}${value ?? "none"}`;
        return (
          <span key={id} style={lineStyle}>
            <input id={id} type="radio" name={groupId} checked={mode === value} style={radioStyle} onChange={() => onChange(value)} />
            <label htmlFor={id} className={LABEL_CLASS}>
              {value ? t[value] : t.noMode}
            </label>
          </span>
        );
      })}
    </fieldset>
  );
}

type SkillRollListProps = { skills: Skill[]; targetId: string; noChannel: boolean; busy: boolean; onRoll: (skill: Skill, index: number) => void };

function SkillRollList({ skills, targetId, noChannel, busy, onRoll }: SkillRollListProps) {
  const t = useTexts().voice;
  if (skills.length === 0) return <p style={{ margin: 0 }}>{t.noSkills}</p>;
  return (
    <ul style={listStyle}>
      {skills.map((skill, index) => {
        const name = skill.name.trim();
        return (
          <li key={index} style={lineStyle}>
            <span style={{ flex: 1 }}>
              {name || t.unnamedSkill} {skill.value}
              {skill.advancement && t.markedSuffix}
            </span>
            {/* Locked without a channel (dimmed) and while a roll is on its way (not dimmed); never disabled, so the focus stays. */}
            <Button
              variant="outline"
              size="sm"
              aria-label={t.rollNamed(name || t.unnamedSkillLower, skill.value)}
              aria-describedby={targetId}
              aria-disabled={noChannel || busy || undefined}
              style={noChannel ? lockedStyle : undefined}
              onClick={() => onRoll(skill, index)}
            >
              {t.roll}
            </Button>
          </li>
        );
      })}
    </ul>
  );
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

// A bound key does nothing while hotkeys are off, so the picker shows only when they are on.
function HotkeySetting() {
  const enabled = useStoreSelector((store) => store.hotkeysEnabled);
  const t = useTexts().voice;
  if (!enabled) return <p style={mutedStyle}>{t.hotkeysOff}</p>;
  return <HotkeyField />;
}

// The picker's own texts come from the host, which has no German.
function HotkeyField() {
  const labelId = useId();
  const binding = useHotkeyBinding(HOTKEY_ID);
  const t = useTexts().voice;
  return (
    <div role="group" aria-labelledby={labelId} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span id={labelId} className={LABEL_CLASS}>
        {t.hotkey(t.hotkeyLabel)}
      </span>
      <HotkeyInput {...binding} />
    </div>
  );
}
