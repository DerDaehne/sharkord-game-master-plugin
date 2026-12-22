import { ChannelType } from "@sharkord/plugin-sdk";
// Deep imports, as on the pages: the ui barrel breaks the type check.
import { actions, createCallAction, useHotkey, useHotkeyBinding, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { Badge } from "@sharkord/ui/src/components/badge";
import { Button } from "@sharkord/ui/src/components/button";
import { HotkeyInput } from "@sharkord/ui/src/components/hotkey-input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@sharkord/ui/src/components/sheet";
import { createContext, Fragment, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import manifest from "../../manifest.json";
import {
  ABILITY_KINDS,
  CONDITION_ATTRIBUTE,
  isNoPush,
  MAX_DEATH_ROLLS,
  type Ability,
  type CharacterPatch,
  type CharacterView,
  type CheckMode,
  type ConditionKey,
  type DeathRolls,
  type GameMasterContract,
  type Pool,
  type Skill,
} from "../contract";
import { marksAdvancement, type CheckOutcome } from "../dice/check";
import type { Texts } from "../texts";
import { characterActions, useCharacters, type CharactersState } from "./characters-store";
import { useLanguage, useTexts } from "./language";
import { LanguageSwitch } from "./language-choice";
import { useActionErrors } from "./patch-editor";
import { cardButton, CardLayer, cardSection, cardTitle, Chevron, useEscapeOf, useOpenCard, type CardKind, type CardRef, type EscapeRef, type OpenCard } from "./sheet/card";
import { commitPool, Meter, SegmentedChoice, ToggleButton, wpCostOf, type SegmentOption } from "./sheet/controls";
import { INPUT_CLASS, LABEL_CLASS, nativeDarkStyle } from "./sheet/fields";
import { abilitiesOf, groupSkills } from "./sheet/view";
import { setVoiceSheetOpen, VOICE_SHEET_WIDTH } from "./voice-sheet-open";

export const HOTKEY_ID = "toggle-character-sheet";

const CONDITIONS = Object.keys(CONDITION_ATTRIBUTE) as ConditionKey[];
const SHEET_PADDING = 16;
// Wide enough for the sheet's left column; the voice and user bars in the sidebar stay free at 1280 px.
const sheetStyle: CSSProperties = { width: `min(${VOICE_SHEET_WIDTH}px, 100vw)`, maxWidth: "none", overflowY: "auto", padding: SHEET_PADDING, outlineStyle: "none" };
// The close button sits in the top right corner.
const headerStyle: CSSProperties = { padding: 0, paddingRight: 24 };
const lineStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 };
const headerLineStyle: CSSProperties = { ...headerStyle, ...lineStyle, flexDirection: "row" };
// A long name breaks here instead of pushing the language switch down.
const titleStyle: CSSProperties = { flex: 1, minWidth: 0, overflowWrap: "anywhere" };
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
const resultStyle: CSSProperties = { padding: "8px 10px", fontSize: 14 };
const columnStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 6 };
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
const headingStyle: CSSProperties = { fontSize: 15, fontWeight: 600, margin: 0 };
const subheadingStyle: CSSProperties = { fontSize: 13, fontWeight: 500, margin: "4px 0 0" };
const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 };
const tabularStyle: CSSProperties = { fontVariantNumeric: "tabular-nums" };
const ellipsisStyle: CSSProperties = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" };
const listRowStyle: CSSProperties = { display: "flex", alignItems: "center" };
const skillRowStyle: CSSProperties = { flex: 1, minWidth: 0, justifyContent: "space-between" };
// As high as the rest of its row, never higher: the rows without a button of their own would grow, and fewer of them would show.
const cardButtonStyle: CSSProperties = { flex: "none", alignSelf: "stretch", width: 36, height: "auto" };
const rowSideStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 6, minWidth: 0 };
const dotStyle: CSSProperties = { width: 6, height: 6, borderRadius: "50%", flexShrink: 0 };
const abilityRowStyle: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, paddingLeft: 12, fontSize: 14 };
/** On a pool field whose typed text differs from the saved value. */
const DRAFT_ATTRIBUTE = "data-draft";

const callAction = createCallAction<GameMasterContract>();

/** The button beside camera and screen share and the sheet it opens; mounted only while the user is in voice. */
export function VoiceSheet() {
  const characters = useCharacters();
  const { language, texts: t } = useLanguage();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const focusWasInside = useRef(false);
  const cardEscape = useRef<OpenCard["onEscape"]>(undefined);
  // Leaving voice unmounts this with the sheet still open.
  useEffect(() => {
    setVoiceSheetOpen(open);
    return () => setVoiceSheetOpen(false);
  }, [open]);
  const toggle = (next: boolean) => {
    if (!next) focusWasInside.current = contentRef.current?.contains(document.activeElement) ?? false;
    setOpen(next);
  };
  useHotkey({ id: HOTKEY_ID, label: t.voice.hotkeyLabel }, () => toggle(!open));
  // Radix closes the sheet on Escape before a field sees the key; over a typed pool value the key only takes that value back, else it closes an open card first.
  const onEscape = (event: Event) => {
    if (document.activeElement?.hasAttribute(DRAFT_ATTRIBUTE)) event.preventDefault();
    else cardEscape.current?.(event);
  };
  // Radix would focus the first control, the language switch, where an arrow key meant to scroll changes the language.
  const focusSheet = (event: Event) => {
    event.preventDefault();
    contentRef.current?.focus();
  };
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
          onEscapeKeyDown={onEscape}
          onOpenAutoFocus={focusSheet}
          onCloseAutoFocus={returnFocus}
        >
          <SheetBody {...characters} content={contentRef} cardEscape={cardEscape} onClose={() => toggle(false)} />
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

type SheetBodyProps = CharactersState & { content: RefObject<HTMLElement | null>; cardEscape: EscapeRef; onClose: () => void };

function SheetBody({ status, characters, error: loadError, content, cardEscape, onClose }: SheetBodyProps) {
  const t = useTexts();
  const active = characters.find((character) => character.active);
  const cards = useOpenCard(active, content, true);
  useEscapeOf(cardEscape, cards.onEscape);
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
      <Head active={active} />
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
          cards={cards}
          busy={busy}
          saveError={error}
          onChange={(patch) => send(() => characterActions.update(active.id, patch))}
          onSet={(patch) => run(() => characterActions.update(active.id, patch))}
        />
      )}
      {!active && <SaveError error={error} />}
      {!cards.open && (
        <>
          <PageButton onClose={onClose} />
          <HotkeySetting />
        </>
      )}
    </>
  );
}

// The sheet closes because it would cover the page, on a phone all of it.
function PageButton({ onClose }: { onClose: () => void }) {
  const t = useTexts().voice;
  const openPage = () => {
    // The page does not read `opened`: only a changed value makes the host close its phone drawer over a page already open.
    actions.openPluginPage(manifest.id, "dragonbane", { opened: String(Date.now()) });
    onClose();
  };
  return (
    <Button variant="outline" size="sm" style={{ width: "100%" }} onClick={openPage}>
      {t.openPage}
    </Button>
  );
}

/** With an active character one line, its introduction left to screen readers; without one the introduction is what the user needs to read. */
function Head({ active }: { active: CharacterView | undefined }) {
  const t = useTexts();
  return (
    <SheetHeader style={active ? headerLineStyle : headerStyle}>
      <SheetTitle style={active && titleStyle}>{active?.name ?? t.common.characterSheet}</SheetTitle>
      <SheetDescription className={active && "sr-only"}>{active ? t.voice.activeIntro : t.voice.noActiveIntro}</SheetDescription>
      {/* In the one line this box steps aside, so the reason of a failed save gets the header's whole width below. */}
      <div style={active ? { display: "contents" } : lineStyle}>
        <LanguageSwitch />
      </div>
    </SheetHeader>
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

function ActiveCharacter({ character, cards, ...changes }: ActiveProps & { cards: OpenCard }) {
  const rolls = useSkillRolls();
  const targetId = useId();
  return (
    <>
      <ValueField character={character} rolls={rolls} {...changes} />
      <RollSetup rolls={rolls} targetId={targetId} />
      {cards.open ? (
        <CardLayer
          cards={cards}
          character={character}
          action={<CardAction character={character} card={cards.open} rolls={rolls} targetId={targetId} busy={changes.busy} onChange={changes.onChange} />}
        />
      ) : (
        <CardOpener value={(kind, index, name) => cards.toggle({ characterId: character.id, kind, index, name })}>
          <SkillList skills={character.skills} rolls={rolls} targetId={targetId} />
          <AbilityList abilities={character.abilities} wp={character.wp} busy={changes.busy} onChange={changes.onChange} />
        </CardOpener>
      )}
    </>
  );
}

const CardOpener = createContext((_kind: CardKind, _index: number, _name: string) => {});

/** The last part of an entry's row; the row itself rolls. */
function CardButton({ kind, index, name }: { kind: CardKind; index: number; name: string }) {
  const t = useTexts();
  const openCard = useContext(CardOpener);
  return (
    <Button variant="ghost" size="sm" aria-label={t.card.named(cardTitle(t, kind, name))} style={cardButtonStyle} onClick={() => openCard(kind, index, name)} {...cardButton({ kind, index })}>
      <Chevron direction="right" />
    </Button>
  );
}

// As wide as its text up to the sheet's width, where a long name wraps; the padding gives one line the small button's 32 px.
const cardRollStyle: CSSProperties = { alignSelf: "flex-start", maxWidth: "100%", height: "auto", padding: "6px 12px", whiteSpace: "normal", overflowWrap: "anywhere" };

type CardActionProps = Omit<AbilityCostProps, "ability" | "wp"> & { character: CharacterView; card: CardRef; rolls: SkillRollsState; targetId: string };

/** What the entry's row does, from its card: the roll, or Use for a cost in whole WP. */
function CardAction({ character, card, rolls, targetId, busy, onChange }: CardActionProps) {
  const t = useTexts();
  if (card.kind === "skill") {
    const skill = character.skills[card.index]!;
    const roll = rollProps(skill, card.index, rolls, targetId);
    return (
      <Button size="sm" {...roll} style={{ ...cardRollStyle, ...roll.style }}>
        {rollName(t, skill)}
      </Button>
    );
  }
  const cost = card.kind === "ability" ? wpCostOf(character.abilities[card.index]!.wpCost) : undefined;
  if (typeof cost !== "number") return null;
  return <UseButton variant="default" name={card.name} cost={cost} wp={character.wp} busy={busy} onChange={onChange} />;
}

type ChoiceProps = { characters: CharacterView[]; active: CharacterView | undefined; busy: boolean; onPick: (id: string | null) => void };

// Shown for a single character too, as it is also the way to play none. No active character is chosen
// for the user: after the active one is deleted, none is.
function CharacterChoice({ characters, active, busy, onPick }: ChoiceProps) {
  const id = useId();
  const t = useTexts().voice;
  if (characters.length === 0) return <p style={{ margin: 0 }}>{t.noCharacter}</p>;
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
        onChange={(event) => onPick(event.currentTarget.value || null)}
      >
        <option value="">{t.noneActive}</option>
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

type ModeValue = CheckMode | "none";

/** The boon or bane of the next roll, and where it goes. */
function RollSetup({ rolls, targetId }: { rolls: SkillRollsState; targetId: string }) {
  const t = useTexts().voice;
  const labelId = useId();
  const options: SegmentOption<ModeValue>[] = [
    { value: "none", label: t.noMode },
    { value: "boon", label: t.boon },
    { value: "bane", label: t.bane },
  ];
  return (
    <div style={columnStyle}>
      <span id={labelId} className={LABEL_CLASS}>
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

type ListSectionProps = { title: string; /** the title is for screen readers only */ titleHidden?: boolean; /** the kind of card opened from here */ cards: CardKind; children: ReactNode };

/** A heading's frame for a list under the value field; the heading takes the focus from a card whose entry went away. */
function ListSection({ title, titleHidden, cards, children }: ListSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} style={columnStyle} {...cardSection(cards)}>
      <h2 id={headingId} tabIndex={-1} {...(titleHidden ? { className: "sr-only" } : { style: headingStyle })}>
        {title}
      </h2>
      {children}
    </section>
  );
}

type SkillListProps = { skills: Skill[]; rolls: SkillRollsState; targetId: string };

// Only groups with skills: the flyout has no room for empty ones.
function SkillList({ skills, rolls, targetId }: SkillListProps) {
  const texts = useTexts();
  const t = texts.view;
  const groups = groupSkills(skills);
  const titles = { core: t.coreSkills, weapon: t.weaponSkills, secondary: t.secondarySkills };
  return (
    // The groups' headings already say what these are, so the title leaves its line to one more skill.
    <ListSection title={texts.sheet.skills} titleHidden cards="skill">
      {skills.length === 0 && <p style={{ margin: 0 }}>{texts.voice.noSkills}</p>}
      {(["core", "weapon", "secondary"] as const)
        .filter((group) => groups[group].length > 0)
        .map((group) => (
          <Fragment key={group}>
            <h3 style={subheadingStyle}>{titles[group]}</h3>
            <ul style={listStyle}>
              {groups[group].map(({ skill, index }) => (
                <SkillRow key={index} skill={skill} index={index} rolls={rolls} targetId={targetId} />
              ))}
            </ul>
          </Fragment>
        ))}
    </ListSection>
  );
}

type SkillRowProps = { skill: Skill; index: number; rolls: SkillRollsState; targetId: string };

const rollName = (t: Texts, { name, value }: Skill) => t.voice.rollNamed(name.trim() || t.voice.unnamedSkillLower, value);

/** What a button that rolls the skill does and when: locked without a channel (dimmed) and while a roll is on its way (not dimmed); never disabled, so the focus stays. */
function rollProps(skill: Skill, index: number, rolls: SkillRollsState, targetId: string) {
  const noChannel = rolls.target === undefined;
  return {
    "aria-describedby": targetId,
    "aria-disabled": noChannel || rolls.busy || undefined,
    style: noChannel ? lockedStyle : undefined,
    onClick: () => void rolls.roll(skill, index),
  };
}

/** The row rolls the skill and is named after that, its mark being part of its description; the button at its end opens the card. */
function SkillRow({ skill, index, rolls, targetId }: SkillRowProps) {
  const t = useTexts();
  const markId = useId();
  const roll = rollProps(skill, index, rolls, targetId);
  return (
    <li style={listRowStyle}>
      <Button
        variant="ghost"
        size="sm"
        aria-label={rollName(t, skill)}
        {...roll}
        aria-describedby={skill.advancement ? `${targetId} ${markId}` : targetId}
        style={{ ...skillRowStyle, ...roll.style }}
      >
        <span style={rowSideStyle}>
          <span aria-hidden="true" className={skill.trained ? "bg-primary" : undefined} style={dotStyle} />
          <span style={ellipsisStyle}>{cardTitle(t, "skill", skill.name)}</span>
        </span>
        <span style={rowSideStyle}>
          {skill.advancement && (
            <>
              <span aria-hidden="true" className="text-amber-500">
                ◆
              </span>
              <span id={markId} className="sr-only">
                {t.view.marked}
              </span>
            </>
          )}
          <span style={tabularStyle}>{skill.value}</span>
        </span>
      </Button>
      <CardButton kind="skill" index={index} name={skill.name} />
    </li>
  );
}

type AbilityListProps = { abilities: Ability[]; wp: Pool; busy: boolean; onChange: (patch: CharacterPatch) => void };

// Using an ability posts nothing and needs no channel: it only spends the WP.
function AbilityList({ abilities, wp, busy, onChange }: AbilityListProps) {
  const texts = useTexts();
  const t = texts.view;
  if (abilities.length === 0) return null;
  const titles = { innate: t.innateAbilities, heroic: t.heroicAbilities };
  return (
    <ListSection title={texts.sheet.abilities} cards="ability">
      {ABILITY_KINDS.filter((kind) => abilities.some((ability) => ability.kind === kind)).map((kind) => (
        <Fragment key={kind}>
          <h3 style={subheadingStyle}>{titles[kind]}</h3>
          <ul style={listStyle}>
            {abilitiesOf(kind, abilities).map(({ ability, index }) => (
              <AbilityRow key={index} index={index} ability={ability} wp={wp} busy={busy} onChange={onChange} />
            ))}
          </ul>
        </Fragment>
      ))}
    </ListSection>
  );
}

type AbilityCostProps = { ability: Ability; wp: Pool; busy: boolean; onChange: (patch: CharacterPatch) => void };

function AbilityRow({ ability, index, ...cost }: AbilityCostProps & { index: number }) {
  const t = useTexts();
  return (
    <li style={abilityRowStyle}>
      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
        <span style={{ fontWeight: 500 }}>{ability.name}</span> <span style={mutedStyle}>{t.abilityKinds[ability.kind]}</span>
      </span>
      <AbilityCost ability={ability} {...cost} />
      <CardButton kind="ability" index={index} name={ability.name} />
    </li>
  );
}

function AbilityCost({ ability, wp, busy, onChange }: AbilityCostProps) {
  const t = useTexts();
  const cost = wpCostOf(ability.wpCost);
  if (cost === "passive") return <Badge variant="outline">{t.view.passive}</Badge>;
  // A word such as "variable": the table settles how much, so there is nothing to spend here.
  if (typeof cost === "string") return <span style={{ ...mutedStyle, whiteSpace: "nowrap" }}>{cost}</span>;
  return <UseButton name={ability.name} cost={cost} wp={wp} busy={busy} onChange={onChange} />;
}

type UseButtonProps = { variant?: "outline" | "default"; name: string; cost: number; wp: Pool; busy: boolean; onChange: (patch: CharacterPatch) => void };

// Spends from the saved WP, as −1 does; with too few it says how many are missing, also to touch and screen readers.
function UseButton({ variant = "outline", name, cost, wp, busy, onChange }: UseButtonProps) {
  const t = useTexts();
  const needId = useId();
  const missing = cost - wp.current;
  const short = missing > 0;
  return (
    <span>
      <Button
        variant={variant}
        size="sm"
        aria-label={t.voice.useNamed(name.trim(), `${cost} ${t.pools.wp}`)}
        aria-describedby={short ? needId : undefined}
        aria-disabled={short || busy || undefined}
        title={short ? t.voice.moreWpNeeded(missing) : undefined}
        style={short ? lockedStyle : undefined}
        onClick={() => short || onChange({ wp: { current: wp.current - cost } })}
      >
        {t.voice.use} · {cost} {t.pools.wp}
      </Button>
      {short && (
        <span id={needId} className="sr-only">
          {t.voice.moreWpNeeded(missing)}
        </span>
      )}
    </span>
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
