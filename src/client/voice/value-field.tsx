// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { MAX_DEATH_ROLLS, type CharacterPatch, type CharacterView, type DeathRolls, type Pool } from "../../contract";
import { useTexts } from "../language";
import { commitPool, Meter, saveLock, ToggleButton } from "../sheet/controls";
import { INPUT_CLASS, LABEL_CLASS, nativeDarkStyle } from "../sheet/fields";
import { columnStyle, errorStyle, lineStyle, lockedStyle, mutedStyle, SaveError, SHEET_PADDING, type ActiveProps } from "./parts";
import { CONDITIONS, rollErrorText, RollResult, type RollResultProps, type SkillRollsState } from "./rolls";
import { NumberSent } from "./waiting-click";

// On a low window it scrolls in itself, so what is below stays reachable.
const valueFieldStyle: CSSProperties = {
  padding: `4px ${SHEET_PADDING}px`,
  display: "flex",
  flexDirection: "column",
  gap: 6,
  maxHeight: "60vh",
  overflowY: "auto",
};
const circleStyle: CSSProperties = { width: 28, height: 28, borderRadius: "50%" };
const conditionGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 };
// The rest of the pool's row; with less room than this the bar takes a line of its own.
const barPlaceStyle: CSSProperties = { flex: "1 1 4rem" };
const poolInputStyle: CSSProperties = { ...nativeDarkStyle, width: "4.25rem", textAlign: "center", fontVariantNumeric: "tabular-nums" };
const wideInputStyle: CSSProperties = { ...poolInputStyle, width: "6.5rem" };
/** Holds two lines of result, as beside the button on a phone, and the offer to push with two rows of buttons. */
const ROLL_PLACE_HEIGHT = "10rem";
// Never follows its content: a height that did would move the rows below under the pointer, and the next click would roll another skill.
const rollPlaceStyle: CSSProperties = {
  height: ROLL_PLACE_HEIGHT,
  overflowY: "auto",
  flexShrink: 0,
  // Room for an error of three lines, so a push button reached with Tab is not left under it.
  scrollPaddingBottom: "4.5rem",
};
// In view even while the offer above it fills the place.
const rollErrorsStyle: CSSProperties = { ...columnStyle, position: "sticky", bottom: 0, paddingTop: 6, background: "var(--background)" };
/** On a field with something typed that Escape takes back, or on the form around it. */
export const DRAFT_ATTRIBUTE = "data-draft";

type ValueFieldProps = ActiveProps & { rolls: SkillRollsState };

// Each change sends one patch from the saved value; the display follows the server's answer.
export function ValueField({ character, busy, saveError, rolls, onChange, onSet }: ValueFieldProps) {
  const t = useTexts();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} style={valueFieldStyle}>
      <h2 id={headingId} className="sr-only">
        {t.voice.quickChanges}
      </h2>
      <PoolRow
        label={t.pools.hp}
        meterLabel={t.view.hitPoints}
        pool={character.hp}
        busy={busy}
        onStep={(current) => onChange({ hp: { current } })}
        onSet={(current, over) => onSet({ hp: { current } }, { hp: { current: over } })}
      />
      {character.hp.current === 0 && <DeathRollCircles rolls={character.deathRolls} busy={busy} onChange={onChange} />}
      <PoolRow
        label={t.pools.wp}
        meterLabel={t.view.willpowerPoints}
        pool={character.wp}
        busy={busy}
        onStep={(current) => onChange({ wp: { current } })}
        onSet={(current, over) => onSet({ wp: { current } }, { wp: { current: over } })}
      />
      <ConditionToggles conditions={character.conditions} busy={busy} onChange={onChange} />
      <RollPlace conditions={character.conditions} saveError={saveError} rolls={rolls} />
    </section>
  );
}

type RollPlaceProps = RollResultProps & { saveError: string | undefined };

/** The end of the value field, always there and always as high: the last roll with its offer and the button that takes it back, and the errors. */
function RollPlace({ conditions, saveError, rolls }: RollPlaceProps) {
  const t = useTexts();
  const hasError = Boolean(saveError || rolls.error);
  // An offer without a result is one whose push is on its way or was refused, so it needs no check of its own.
  const empty = !rolls.rolled && !rolls.undone && !rolls.busy && !hasError;
  const place = useRef<HTMLDivElement>(null);
  const errors = useRef<HTMLDivElement>(null);
  // An error that arrives over the push button just pressed scrolls the place only: scrollIntoView could move the sheet and its rows too.
  useEffect(() => {
    const focused = document.activeElement;
    if (!focused || !errors.current || !place.current?.contains(focused)) return;
    const covered = focused.getBoundingClientRect().bottom - errors.current.getBoundingClientRect().top;
    if (covered > 0) place.current.scrollTop += covered;
  }, [saveError, rolls.error]);
  return (
    <div ref={place} style={rollPlaceStyle}>
      <RollResult conditions={conditions} rolls={rolls} />
      {empty && <p style={mutedStyle}>{t.voice.resultPlace}</p>}
      {hasError && (
        <div ref={errors} style={rollErrorsStyle}>
          <SaveError error={saveError} />
          {rolls.error && (
            <p role="alert" style={errorStyle}>
              {rollErrorText(t, rolls.error, rolls.refused)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

type DeathRollCirclesProps = { rolls: DeathRolls; busy: boolean; onChange: (patch: CharacterPatch) => void };

/** Both counts as circles to fill, as on a paper sheet. One line at the sheet's full width; the value field has no height to spare for a second. */
function DeathRollCircles({ rolls, busy, onChange }: DeathRollCirclesProps) {
  const t = useTexts().deathRolls;
  const titleId = useId();
  const group = useRef<HTMLDivElement>(null);
  // HP above 0 takes the circles away, also from under the focus; the HP field before them takes it over.
  // A layout effect cleans up while the circles are still in the page and one of them still has the focus.
  useLayoutEffect(() => {
    const row = group.current;
    return () => {
      if (row?.contains(document.activeElement)) row.previousElementSibling?.querySelector("input")?.focus();
    };
  }, []);
  return (
    <div ref={group} role="group" aria-labelledby={titleId} style={lineStyle}>
      <span id={titleId} className={LABEL_CLASS}>
        {t.title}
      </span>
      {(["successes", "failures"] as const).map((key) => (
        <span key={key} style={{ display: "inline-flex", alignItems: "center" }}>
          <span style={{ ...mutedStyle, marginRight: 2 }}>{t[key]}</span>
          {Array.from({ length: MAX_DEATH_ROLLS }, (_, index) => index + 1).map((circle) => (
            <Button
              key={circle}
              variant="ghost"
              size="icon"
              aria-label={t.circle(t.count[key], circle, MAX_DEATH_ROLLS)}
              aria-pressed={rolls[key] >= circle}
              // The last filled circle does something else than the ones before it, under the same name.
              value={rolls[key]}
              {...saveLock(busy)}
              style={circleStyle}
              // the last filled circle takes itself back
              onClick={() => onChange({ deathRolls: { [key]: rolls[key] === circle ? circle - 1 : circle } })}
            >
              <CircleIcon filled={rolls[key] >= circle} />
            </Button>
          ))}
        </span>
      ))}
      <span aria-live="polite" className="sr-only">
        {t.tally(rolls.successes, rolls.failures, MAX_DEATH_ROLLS)}
      </span>
    </div>
  );
}

const CircleIcon = ({ filled }: { filled: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <circle cx="8" cy="8" r="6.5" />
  </svg>
);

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

type PoolRowProps = {
  label: string;
  meterLabel: string;
  pool: Pool;
  busy: boolean;
  onStep: (current: number) => void;
  onSet: PoolInputProps["onSet"];
};

// The server refuses a value below 0 or above max, so those buttons send nothing.
function PoolRow({ label, meterLabel, pool, busy, onStep, onSet }: PoolRowProps) {
  const id = useId();
  return (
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
      <div style={barPlaceStyle}>
        <Meter label={meterLabel} pool={pool} />
      </div>
    </div>
  );
}

type PoolInputProps = { id: string; pool: Pool; /** `over` is the value the typing began on, which another one may have replaced since */ onSet: (current: number, over: number) => Promise<unknown> };

/**
 * The pool's current value to type over. A typed text is a draft that Enter or leaving the field sets and
 * Escape takes back; without one the field shows the saved value, so a change from elsewhere shows at once.
 */
export function PoolInput({ id, pool, onSet }: PoolInputProps) {
  const numberSent = useContext(NumberSent);
  const [draft, setDraft] = useState<string>();
  /** what the field showed when the typing began: the saved value, or one still on its way, which the server has by the time the next one arrives */
  const [draftOver, setDraftOver] = useState(pool.current);
  /** a value on its way, shown until its own answer, or until the saved value is neither the one it was sent over nor the one the typing began on */
  const [sent, setSent] = useState<{ value: number; over: number[] }>();
  const shown = sent?.over.includes(pool.current) ? sent.value : pool.current;
  // The draft ends here, so the blur that follows Enter finds none and sends nothing.
  const commit = () => {
    if (draft === undefined) return;
    setDraft(undefined);
    const value = commitPool(draft, shown, pool.max);
    if (value === undefined) return;
    const mine = { value, over: [pool.current, draftOver] };
    setSent(mine);
    const answer = onSet(value, draftOver).finally(() => setSent((current) => (current === mine ? undefined : current)));
    numberSent(answer);
  };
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
      style={pool.max > 999 ? wideInputStyle : poolInputStyle}
      {...(differs && { [DRAFT_ATTRIBUTE]: "" })}
      onChange={(event) => {
        if (draft === undefined) setDraftOver(shown);
        setDraft(event.currentTarget.value);
      }}
      onBlur={commit}
      onKeyDown={onKeyDown}
      // Chromium selects nothing on a double click beside the digits, and what is typed next would join the old number.
      onDoubleClick={(event) => event.currentTarget.select()}
      // A focused number field steps its value on the wheel; without the focus the wheel scrolls the sheet.
      onWheel={(event) => event.currentTarget.blur()}
    />
  );
}

type StepButtonProps = { name: string; text: string; blocked: boolean; busy: boolean; onClick: () => void };

export function StepButton({ name, text, blocked, busy, onClick }: StepButtonProps) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={name}
      {...saveLock(busy, blocked)}
      style={blocked ? lockedStyle : undefined}
      onClick={() => blocked || onClick()}
    >
      {text}
    </Button>
  );
}
