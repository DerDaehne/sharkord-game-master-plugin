// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { MAX_DEATH_ROLLS, type CharacterPatch, type CharacterView, type DeathRolls, type Pool } from "../../contract";
import { useTexts } from "../language";
import { commitPool, Meter, ToggleButton } from "../sheet/controls";
import { INPUT_CLASS, LABEL_CLASS, nativeDarkStyle } from "../sheet/fields";
import { columnStyle, errorStyle, lineStyle, lockedStyle, mutedStyle, SaveError, type ActiveProps } from "./parts";
import { CONDITIONS, RollResult, type RollResultProps, type SkillRollsState } from "./rolls";

export const SHEET_PADDING = 16;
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
  gap: 6,
  maxHeight: "60vh",
  overflowY: "auto",
  // The sheet is a flex column: a part that scrolls in itself would otherwise shrink to nothing once the sheet is full.
  flexShrink: 0,
};
const circleStyle: CSSProperties = { width: 28, height: 28, borderRadius: "50%" };
const conditionGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 };
// The rest of the pool's row; with less room than this the bar takes a line of its own.
const barPlaceStyle: CSSProperties = { flex: "1 1 4rem" };
const poolInputStyle: CSSProperties = { ...nativeDarkStyle, width: "4.25rem", textAlign: "center", fontVariantNumeric: "tabular-nums" };
/** Holds one line of result and the offer to push with two rows of buttons. */
const ROLL_PLACE_HEIGHT = "8.625rem";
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
/** On a pool field whose typed text differs from the saved value. */
export const DRAFT_ATTRIBUTE = "data-draft";

type ValueFieldProps = ActiveProps & { rolls: SkillRollsState };

// Each change sends one patch from the saved value; the display follows the server's answer.
export function ValueField({ character, busy, saveError, rolls, onChange, onSet }: ValueFieldProps) {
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
      {character.hp.current === 0 && <DeathRollCircles rolls={character.deathRolls} busy={busy} onChange={onChange} />}
      <PoolRow
        label={t.pools.wp}
        meterLabel={t.view.willpowerPoints}
        pool={character.wp}
        busy={busy}
        onStep={(current) => onChange({ wp: { current } })}
        onSet={(current) => onSet({ wp: { current } })}
      />
      <ConditionToggles conditions={character.conditions} busy={busy} onChange={onChange} />
      <RollPlace conditions={character.conditions} saveError={saveError} rolls={rolls} />
    </section>
  );
}

type RollPlaceProps = RollResultProps & { saveError: string | undefined };

/** The end of the value field, always there and always as high: the last roll with its offer, and the errors. */
function RollPlace({ conditions, saveError, rolls }: RollPlaceProps) {
  const t = useTexts();
  const hasError = Boolean(saveError || rolls.error);
  // An offer without a result is one whose push is on its way or was refused, so it needs no check of its own.
  const empty = !rolls.rolled && !rolls.busy && !hasError;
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
          {/* the server's message as it came, behind the client's own prefix */}
          {rolls.error && (
            <p role="alert" style={errorStyle}>
              {t.voice.notRolled(rolls.error)}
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
              aria-disabled={busy || undefined}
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
