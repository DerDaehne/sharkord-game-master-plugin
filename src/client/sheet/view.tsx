// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { createContext, useContext, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { findHeroic, findSkill } from "../../content";
import { ATTRIBUTE_CONDITION, ATTRIBUTE_KEYS, MAX_DEATH_ROLLS, type Ability, type AbilityKind, type Character, type DamageBonus, type GearItem, type Pool, type Protection, type Skill, type Weapon } from "../../contract";
import type { Language, Texts } from "../../texts";
import { useLanguage, useTexts } from "../language";
import { Card, cardButton, CardLayer, cardSection, orDash, requirementText, useEscapeOf, useOpenCard, type CardKind, type EscapeRef, type OpenCard } from "./card";
import { Meter, wpCostOf } from "./controls";
import { useFitsWidth } from "./fields";

// Classes from the host's ui sources only; sizes and tabular numbers the host's CSS may lack are inline.
const MUTED_XS = "text-xs text-muted-foreground";
const MUTED_SM = "text-sm text-muted-foreground";
// The host's Badge in its destructive variant.
const DESTRUCTIVE_BADGE_CLASS =
  "inline-flex items-center justify-center rounded-full border px-2 py-0.5 text-xs font-medium w-fit whitespace-nowrap shrink-0 overflow-hidden border-transparent bg-destructive text-white dark:bg-destructive/60";

const tabular: CSSProperties = { fontVariantNumeric: "tabular-nums" };
// Two columns once both get 30rem, one below that; the DOM order stays the reading order.
const flowStyle: CSSProperties = { columns: "30rem 2", columnGap: 24 };
const sectionStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 10, minWidth: 0, breakInside: "avoid", marginBottom: 24 };
const headingStyle: CSSProperties = { fontSize: 15, fontWeight: 600, margin: 0 };
const subheadingStyle: CSSProperties = { fontSize: 13, fontWeight: 500, margin: "4px 0 0" };
const lineStyle: CSSProperties = { margin: 0 };
const spreadStyle: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 };
const ellipsisStyle: CSSProperties = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const rowLine: CSSProperties = { borderBottom: "1px solid var(--border)" };

const tilesStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 };
const tileStyle: CSSProperties = { padding: "8px 10px", display: "flex", flexDirection: "column", gap: 2, minWidth: 0 };
const attributeValueStyle: CSSProperties = { ...tabular, fontSize: 24, fontWeight: 600, lineHeight: 1.25 };
// Side by side down to a phone's width; narrower, name and value would run into the other pool.
const poolsStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(9rem, 1fr))", gap: "12px 24px" };
const poolNumberStyle: CSSProperties = { ...tabular, fontSize: 20, fontWeight: 600 };

const skillsStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 15rem), 1fr))", columnGap: 24 };
// The host's button centres one line of medium text; a row fills its list, and its padding stands out on both sides so the texts line up with the headings.
const entryStyle: CSSProperties = { height: "auto", whiteSpace: "normal", textAlign: "left", fontWeight: 400 };
const entryRowStyle: CSSProperties = { ...entryStyle, width: "calc(100% + 12px)", margin: "0 -6px" };
const skillRowStyle: CSSProperties = {
  ...entryRowStyle,
  display: "grid",
  gridTemplateColumns: "10px minmax(0, 1fr) 2.4rem 1.6rem 0.9rem",
  gap: 6,
  alignItems: "baseline",
  padding: "5px 6px",
  fontSize: 14,
};
const dotCellStyle: CSSProperties = { display: "flex", alignSelf: "center" };
const dotStyle: CSSProperties = { width: 6, height: 6, borderRadius: "50%" };
const skillValueStyle: CSSProperties = { ...tabular, textAlign: "right", fontWeight: 500 };

const abilityRowStyle: CSSProperties = { ...entryRowStyle, ...spreadStyle, padding: "6px" };
const tableStyle: CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const headerCellStyle: CSSProperties = { textAlign: "left", fontWeight: 500, padding: "4px 8px 4px 0" };
const cellStyle: CSSProperties = { padding: "5px 8px 5px 0", borderTop: "1px solid var(--border)" };
const itemRowStyle: CSSProperties = { ...entryRowStyle, ...spreadStyle, padding: "5px 6px" };
// A name inside a line of text or a table cell.
const entryNameStyle: CSSProperties = { ...entryStyle, display: "inline", padding: "2px 6px", margin: "0 -6px" };
// The room at the sides keeps the names' own padding from being cut off.
const tableFrameStyle: CSSProperties = { overflowX: "auto", margin: "0 -6px", padding: "0 6px" };
const notesListStyle: CSSProperties = { display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: "2px 12px", margin: 0 };
const wrapStyle: CSSProperties = { margin: 0, overflowWrap: "anywhere" };

// Edge to edge across the page's 16 px padding; a sticky element inside a multi-column flow sticks unreliably, so it sits before it.
const barStyle: CSSProperties = {
  position: "sticky",
  top: 0,
  zIndex: 1,
  display: "flex",
  gap: 4,
  overflowX: "auto",
  // a scrolling flex item may shrink below its content: the page's column would squeeze the bar to its padding
  flexShrink: 0,
  margin: "0 -16px",
  padding: "6px 16px",
  background: "var(--background)",
  // a line above and below
  borderStyle: "solid none",
  borderWidth: 1,
  borderColor: "var(--border)",
};
/** Space between the bar and a section that a jump brings up, or a field the keyboard focuses. */
const BELOW_BAR = 8;
/** How far below the bar a section must still reach to stay the current one. */
const SPY_MARGIN = 24;
/** A jump counts as finished this long after its last scroll event, where the browser sends no scrollend. */
const SETTLE_MS = 100;
/** Where the browser sends scrollend, a jump counts as finished this long after its last scroll event, should scrollend not come. */
const SCROLLEND_SAFETY_MS = 1500;

/** The least width that leaves the list room beside the card's column. */
const COLUMN_MIN_WIDTH = 640;
const CARD_GAP = 16;
const withColumnStyle: CSSProperties = { display: "grid", gridTemplateColumns: "minmax(0, 1fr) 18rem", columnGap: CARD_GAP };
const columnStyle: CSSProperties = { display: "flex", paddingLeft: CARD_GAP, borderLeft: "1px solid var(--border)", minWidth: 0 };

type Cards = Pick<OpenCard, "open" | "toggle"> & { characterId: string; /** the open card's element */ cardId: string };
const CardsContext = createContext<Cards | undefined>(undefined);

type SheetViewProps = {
  character: Character;
  /** the page's scroll container: a bar before the flow jumps to each section */
  sectionBar?: RefObject<HTMLElement | null>;
  /** given where a dialog around the view closes on Escape */
  escape?: EscapeRef;
};

/** The whole sheet as text and numbers, in reading order, with an entry's card in a column beside it, or in its place where there is no room for both. */
export function SheetView({ character, sectionBar, escape }: SheetViewProps) {
  const t = useTexts();
  const flowRef = useRef<HTMLDivElement>(null);
  const [surfaceRef, hasColumn] = useFitsWidth(COLUMN_MIN_WIDTH);
  const [barHeight, setBarHeight] = useState(0);
  const cardId = useId();
  const cards = useOpenCard(character, surfaceRef, !hasColumn);
  useEscapeOf(escape, cards.onEscape);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") cards.onEscape(event);
  };
  const titles = [t.view.stats, t.sheet.skills, t.sheet.abilities, t.view.gear, t.sheet.notes];
  const flow = (
    <div ref={flowRef} style={flowStyle}>
      <StatsSection character={character} />
      <SkillsSection skills={character.skills} />
      <AbilitiesSection abilities={character.abilities} />
      <GearSection character={character} />
      <NotesSection character={character} />
    </div>
  );
  return (
    <CardsContext value={{ open: cards.open, toggle: cards.toggle, characterId: character.id, cardId }}>
      {sectionBar && !cards.layer && <SectionBar scroller={sectionBar} flow={flowRef} titles={titles} onHeight={setBarHeight} />}
      <div ref={surfaceRef} style={hasColumn ? withColumnStyle : undefined} onKeyDown={onKeyDown}>
        {cards.layer ? <CardLayer cards={cards} character={character} /> : flow}
        {hasColumn && <CardColumn character={character} top={barHeight + CARD_GAP} />}
      </div>
    </CardsContext>
  );
}

/** Always there beside the list, so opening a card moves nothing; a screen reader hears the card that arrives. */
function CardColumn({ character, top }: { character: Character; top: number }) {
  const { open, cardId } = useContext(CardsContext)!;
  const t = useTexts().card;
  return (
    <div style={columnStyle}>
      <div role="region" aria-label={t.title} aria-live="polite" style={{ position: "sticky", top, alignSelf: "start", flex: 1, minWidth: 0 }}>
        {open ? (
          <Card id={cardId} character={character} card={open} />
        ) : (
          <p className={MUTED_SM} style={lineStyle}>
            {t.empty}
          </p>
        )}
      </div>
    </div>
  );
}

type EntryButtonProps = { kind: CardKind; index: number; name: string; style: CSSProperties; children: ReactNode };

/** An entry's row, or its name, as the button that opens its card and closes it again. */
function EntryButton({ kind, index, name, style, children }: EntryButtonProps) {
  const { open, toggle, characterId, cardId } = useContext(CardsContext)!;
  const isOpen = open?.kind === kind && open.index === index;
  return (
    <Button
      variant={isOpen ? "secondary" : "ghost"}
      size="sm"
      aria-expanded={isOpen}
      aria-controls={isOpen ? cardId : undefined}
      style={style}
      onClick={() => toggle({ characterId, kind, index, name })}
      {...cardButton({ kind, index })}
    >
      {children}
    </Button>
  );
}

/** Kin, profession and age as one line, the empty ones left out; nothing when all are empty. */
export function IdentityLine({ character }: { character: Character }) {
  const parts = [character.kin, character.profession, character.age].map((part) => part.trim()).filter((part) => part !== "");
  if (parts.length === 0) return null;
  return (
    <p className={MUTED_SM} style={lineStyle}>
      {parts.join(" · ")}
    </p>
  );
}

// The heading takes the focus from a jump in the section bar, and from a card whose entry went away.
function ViewSection({ title, cards = [], children }: { title: string; /** the kinds of card opened from here */ cards?: CardKind[]; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} style={sectionStyle} {...(cards.length > 0 && cardSection(...cards))}>
      <h2 id={headingId} tabIndex={-1} style={headingStyle}>
        {title}
      </h2>
      {children}
    </section>
  );
}

type SectionBarProps = { scroller: RefObject<HTMLElement | null>; flow: RefObject<HTMLElement | null>; titles: string[]; onHeight: (height: number) => void };

function SectionBar({ scroller, flow, titles, onHeight }: SectionBarProps) {
  const t = useTexts().view;
  const barRef = useRef<HTMLElement>(null);
  const { current, jumpTo } = useSectionSpy(scroller, barRef, flow);
  useScrollPaddingBelow(scroller, barRef, onHeight);
  return (
    <nav ref={barRef} aria-label={t.sections} style={barStyle}>
      {titles.map((title, index) => (
        <Button
          key={title}
          size="sm"
          variant={index === current ? "secondary" : "ghost"}
          aria-current={index === current ? "location" : undefined}
          onClick={() => jumpTo(index)}
        >
          {title}
        </Button>
      ))}
    </nav>
  );
}

type ScrollView = { scrollTop: number; clientHeight: number; scrollHeight: number };
/** Where a section starts and ends, in its scroll container's content coordinates. */
export type SectionBounds = { top: number; bottom: number };

/**
 * The current section: the first, in reading order, whose end lies more than the bar's height and a margin below
 * the container's top, so a second column starting at the top does not win; at the end of a scroll range the last.
 */
export function currentSection(sections: readonly SectionBounds[], view: ScrollView, barHeight: number): number {
  const last = sections.length - 1;
  // without a scroll range the container is at its start as much as at its end
  const atEnd = view.scrollTop > 0 && view.scrollTop + view.clientHeight >= view.scrollHeight - 1;
  if (atEnd) return last;
  const index = sections.findIndex((section) => section.bottom - view.scrollTop > barHeight + SPY_MARGIN);
  return index === -1 ? last : index;
}

const heightOf = (element: Element | null) => element?.getBoundingClientRect().height ?? 0;

function sectionBounds(container: HTMLElement, flow: HTMLElement): SectionBounds[] {
  const origin = container.getBoundingClientRect().top - container.scrollTop;
  return Array.from(flow.children, (section) => {
    const rect = section.getBoundingClientRect();
    return { top: rect.top - origin, bottom: rect.bottom - origin };
  });
}

/** A jump in flight has no resting place yet; once settled, it remembers where it came to rest. */
type Jump = { restingTop?: number };

// During a jump's smooth scroll the events pass every section in between, and in two columns a jumped-to section
// can rest where the rule names another one: the jumped-to one stays current until the user scrolls on.
function useSectionSpy(scroller: RefObject<HTMLElement | null>, bar: RefObject<HTMLElement | null>, flow: RefObject<HTMLElement | null>) {
  const [current, setCurrent] = useState(0);
  const jump = useRef<Jump>(undefined);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inFlight = () => jump.current !== undefined && jump.current.restingTop === undefined;

  const settle = () => {
    clearTimeout(settleTimer.current);
    if (inFlight()) jump.current = { restingTop: scroller.current?.scrollTop };
  };
  // every scroll event of a jump moves its end on; on slow frames two events lie further apart than SETTLE_MS
  const holdUntilSettled = () => {
    clearTimeout(settleTimer.current);
    jump.current = {};
    settleTimer.current = setTimeout(settle, "onscrollend" in window ? SCROLLEND_SAFETY_MS : SETTLE_MS);
  };
  const update = () => {
    const container = scroller.current;
    if (!container || !flow.current) return;
    if (inFlight() || jump.current?.restingTop === container.scrollTop) return;
    jump.current = undefined;
    setCurrent(currentSection(sectionBounds(container, flow.current), container, heightOf(bar.current)));
  };
  const onScroll = () => {
    if (inFlight()) holdUntilSettled();
  };
  useScrollListener(scroller, { onScroll, onFrame: update, onEnd: settle });
  useEffect(() => () => clearTimeout(settleTimer.current), []);

  const jumpTo = (index: number) => {
    const container = scroller.current;
    const section = flow.current?.children[index];
    if (!container || !flow.current || !section) return;
    const top = sectionBounds(container, flow.current)[index]!.top - heightOf(bar.current) - BELOW_BAR;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
    section.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    setCurrent(index);
    holdUntilSettled();
    // a jump that goes nowhere sends no scroll event and no scrollend: it is at rest at once
    const reachable = Math.min(Math.max(top, 0), container.scrollHeight - container.clientHeight);
    if (Math.abs(reachable - container.scrollTop) < 1) settle();
  };
  return { current, jumpTo };
}

type ScrollHandlers = { onScroll: () => void; onFrame: () => void; onEnd: () => void };

/** `onScroll` on every scroll event, `onFrame` once at the start and at most once a frame after events, `onEnd` on scrollend. */
function useScrollListener(scroller: RefObject<HTMLElement | null>, handlers: ScrollHandlers) {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    const container = scroller.current;
    if (!container) return;
    let frame = 0;
    const onFrame = () => {
      frame = 0;
      latest.current.onFrame();
    };
    const onScroll = () => {
      latest.current.onScroll();
      if (frame === 0) frame = requestAnimationFrame(onFrame);
    };
    const onEnd = () => latest.current.onEnd();
    container.addEventListener("scroll", onScroll, { passive: true });
    container.addEventListener("scrollend", onEnd);
    onFrame();
    return () => {
      container.removeEventListener("scroll", onScroll);
      container.removeEventListener("scrollend", onEnd);
      cancelAnimationFrame(frame);
    };
  }, [scroller]);
}

// Keyboard focus that the browser scrolls into view stops below the bar, not under it; `onHeight` gets the same measure.
function useScrollPaddingBelow(scroller: RefObject<HTMLElement | null>, bar: RefObject<HTMLElement | null>, onHeight: (height: number) => void) {
  useEffect(() => {
    const container = scroller.current;
    const element = bar.current;
    if (!container || !element) return;
    const observer = new ResizeObserver(() => {
      const height = heightOf(element);
      container.style.scrollPaddingTop = `${height + BELOW_BAR}px`;
      onHeight(height);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      container.style.scrollPaddingTop = "";
    };
  }, [scroller, bar, onHeight]);
}

const Subheading = ({ children }: { children: ReactNode }) => (
  <h3 className="text-muted-foreground" style={subheadingStyle}>
    {children}
  </h3>
);

function NoEntries() {
  const t = useTexts().view;
  return (
    <p className={MUTED_SM} style={lineStyle}>
      {t.none}
    </p>
  );
}

/** A damage bonus as the sheet shows it: "+d4", or a dash for none. */
export const damageBonusText = (t: Texts, bonus: DamageBonus) => (bonus === "none" ? "—" : `+${t.damageBonuses[bonus]}`);

function StatsSection({ character }: { character: Character }) {
  const t = useTexts();
  return (
    <ViewSection title={t.view.stats}>
      <AttributeTiles character={character} />
      <div style={poolsStyle}>
        <PoolLine label={t.view.hitPoints} pool={character.hp}>
          <DeathRollsLine character={character} />
        </PoolLine>
        <PoolLine label={t.view.willpowerPoints} pool={character.wp} />
      </div>
      <p className="text-sm" style={lineStyle}>
        {t.sheet.movement} <b style={tabular}>{character.movement}</b>
        {" · "}
        {t.sheet.damageBonus(t.attributes.STR)} <b>{damageBonusText(t, character.damageBonus.STR)}</b>
        {" · "}
        {t.attributes.AGL} <b>{damageBonusText(t, character.damageBonus.AGL)}</b>
      </p>
    </ViewSection>
  );
}

/** Each attribute with the condition bound to it, in the rulebook's order. */
function AttributeTiles({ character }: { character: Character }) {
  const t = useTexts();
  return (
    <div style={tilesStyle}>
      {ATTRIBUTE_KEYS.map((key) => (
        <div key={key} className="rounded-md border" style={tileStyle}>
          <span className={MUTED_XS}>{t.attributes[key]}</span>
          <span style={attributeValueStyle}>{character.attributes[key]}</span>
          <ConditionState name={t.conditions[ATTRIBUTE_CONDITION[key]]} active={character.conditions[ATTRIBUTE_CONDITION[key]]} />
        </div>
      ))}
    </div>
  );
}

// Badge or plain word tells the state only by its look, so a screen reader gets it as a word.
function ConditionState({ name, active }: { name: string; active: boolean }) {
  const t = useTexts().view;
  if (!active) {
    return (
      <span className={MUTED_XS} style={ellipsisStyle}>
        {name}
        <span className="sr-only"> {t.conditionInactive}</span>
      </span>
    );
  }
  return (
    <span style={ellipsisStyle}>
      <span className={DESTRUCTIVE_BADGE_CLASS} style={{ maxWidth: "100%" }}>
        {name}
      </span>
      <span className="sr-only"> {t.conditionActive}</span>
    </span>
  );
}

function PoolLine({ label, pool, children }: { label: string; pool: Pool; children?: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <div style={spreadStyle}>
        <span className="text-sm font-medium">{label}</span>
        <span style={poolNumberStyle}>
          {pool.current} <span className="text-sm font-medium text-muted-foreground">/ {pool.max}</span>
        </span>
      </div>
      <Meter label={label} pool={pool} />
      {children}
    </div>
  );
}

/** Both counts of death rolls in words; nothing above 0 HP, where none are rolled. Wraps also in a table cell that does not. */
export function DeathRollsLine({ character, style }: { character: Character; style?: CSSProperties }) {
  const t = useTexts().deathRolls;
  if (character.hp.current > 0) return null;
  const { successes, failures } = character.deathRolls;
  return (
    <p className="text-sm" style={{ ...lineStyle, ...tabular, whiteSpace: "normal", ...style }}>
      {t.tally(successes, failures, MAX_DEATH_ROLLS)}
    </p>
  );
}

type SkillGroup = "core" | "weapon" | "secondary";
/** A skill with its index in the character's list, which a roll or a card names it by. */
type IndexedSkill = { skill: Skill; index: number };

/** The skills by the catalog's group of their name in either language, each group in the stored order; unknown names are secondary. */
export function groupSkills(skills: readonly Skill[]): Record<SkillGroup, IndexedSkill[]> {
  const groups: Record<SkillGroup, IndexedSkill[]> = { core: [], weapon: [], secondary: [] };
  skills.forEach((skill, index) => groups[findSkill(skill.name)?.group ?? "secondary"].push({ skill, index }));
  return groups;
}

function SkillsSection({ skills }: { skills: readonly Skill[] }) {
  const texts = useTexts();
  const t = texts.view;
  const groups = groupSkills(skills);
  const titles: Record<SkillGroup, string> = { core: t.coreSkills, weapon: t.weaponSkills, secondary: t.secondarySkills };
  return (
    <ViewSection title={texts.sheet.skills} cards={["skill"]}>
      <p className={MUTED_XS} style={lineStyle}>
        {t.legend}
      </p>
      {(["core", "weapon", "secondary"] as const).map((group) => (
        <SkillGroupList key={group} title={titles[group]} rows={groups[group]} />
      ))}
    </ViewSection>
  );
}

function SkillGroupList({ title, rows }: { title: string; rows: IndexedSkill[] }) {
  return (
    <>
      <Subheading>{title}</Subheading>
      {rows.length === 0 ? (
        <NoEntries />
      ) : (
        <div style={skillsStyle}>
          {rows.map(({ skill, index }) => (
            <SkillLine key={index} skill={skill} index={index} />
          ))}
        </div>
      )}
    </>
  );
}

function SkillLine({ skill, index }: IndexedSkill) {
  const t = useTexts();
  return (
    <div data-skill-index={index} style={rowLine}>
      <EntryButton kind="skill" index={index} name={skill.name} style={skillRowStyle}>
        <span style={dotCellStyle}>
          {skill.trained && <span aria-hidden="true" className="bg-primary" style={dotStyle} />}
          {skill.trained && <span className="sr-only">{t.view.trained}</span>}
        </span>
        <span title={skill.name} style={ellipsisStyle}>
          {skill.name}
        </span>
        <span className={MUTED_XS}>{t.attributes[skill.attribute]}</span>
        <span style={skillValueStyle}>{skill.value}</span>
        <span>
          {skill.advancement && (
            <span aria-hidden="true" className="text-amber-500">
              ◆
            </span>
          )}
          {skill.advancement && <span className="sr-only">{t.view.marked}</span>}
        </span>
      </EntryButton>
    </div>
  );
}

/** An ability's cost as the sheet shows it: "3 WP" for points to spend, else muted, "passive" in the user's language or the text as typed. */
export function abilityCost(t: Texts, wpCost: string): { text: string; muted: boolean } {
  const cost = wpCostOf(wpCost);
  if (typeof cost === "number") return { text: `${cost} ${t.pools.wp}`, muted: false };
  return { text: cost === "passive" ? t.view.passive : cost, muted: true };
}

/** An ability with its index in the character's list, which a card names it by. */
type IndexedAbility = { ability: Ability; index: number };

/** The abilities of one kind in the stored order. */
export const abilitiesOf = (kind: AbilityKind, abilities: readonly Ability[]): IndexedAbility[] =>
  abilities.map((ability, index) => ({ ability, index })).filter(({ ability }) => ability.kind === kind);

function AbilitiesSection({ abilities }: { abilities: readonly Ability[] }) {
  const t = useTexts();
  return (
    <ViewSection title={t.sheet.abilities} cards={["ability"]}>
      <Subheading>{t.view.innateAbilities}</Subheading>
      <AbilityList rows={abilitiesOf("innate", abilities)} />
      <Subheading>{t.view.heroicAbilities}</Subheading>
      <AbilityList rows={abilitiesOf("heroic", abilities)} />
    </ViewSection>
  );
}

function AbilityList({ rows }: { rows: IndexedAbility[] }) {
  if (rows.length === 0) return <NoEntries />;
  return (
    <div>
      {rows.map((row) => (
        <AbilityLine key={row.index} {...row} />
      ))}
    </div>
  );
}

/** What stands beside an ability's name: what it asks for where the catalog names something, else its kind. */
function abilityNote(t: Texts, language: Language, { name, kind }: Ability): string {
  const catalog = kind === "heroic" ? findHeroic(name) : undefined;
  return catalog?.requirement ? requirementText(t, language, catalog) : t.abilityKinds[kind];
}

function AbilityLine({ ability, index }: IndexedAbility) {
  const { language, texts: t } = useLanguage();
  const cost = abilityCost(t, ability.wpCost);
  return (
    <div style={rowLine}>
      <EntryButton kind="ability" index={index} name={ability.name} style={abilityRowStyle}>
        <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
          <span className="text-sm font-medium">{ability.name}</span> <span className={MUTED_XS}>{abilityNote(t, language, ability)}</span>
        </span>
        <span className={cost.muted ? MUTED_SM : "text-sm font-medium"} style={{ ...tabular, whiteSpace: "nowrap" }}>
          {cost.text}
        </span>
      </EntryButton>
    </div>
  );
}

function ProtectionName({ slot, protection }: { slot: "armor" | "helmet"; protection: Protection | null }) {
  if (!protection) return "—";
  return (
    <EntryButton kind={slot} index={0} name={protection.name} style={entryNameStyle}>
      {protection.name} ({protection.rating})
    </EntryButton>
  );
}

function GearSection({ character }: { character: Character }) {
  const t = useTexts();
  const { gold, silver, copper } = character.coins;
  return (
    <ViewSection title={t.view.gear} cards={["weapon", "armor", "helmet", "item"]}>
      <Subheading>{t.sheet.weapons}</Subheading>
      <WeaponTable weapons={character.weapons} />
      <p className="text-sm" style={wrapStyle}>
        {t.sheet.armor}: <ProtectionName slot="armor" protection={character.armor} /> · {t.sheet.helmet}: <ProtectionName slot="helmet" protection={character.helmet} />
      </p>
      <Subheading>{t.view.inventory}</Subheading>
      <Inventory gear={character.gear} />
      <p className="text-sm" style={{ ...lineStyle, ...tabular }}>
        {t.sheet.coins}: {t.view.coins(gold, silver, copper)}
      </p>
    </ViewSection>
  );
}

// A native table: without fields its text wraps, and the frame scrolls sideways only where even that does not fit.
function WeaponTable({ weapons }: { weapons: readonly Weapon[] }) {
  const t = useTexts().sheet;
  if (weapons.length === 0) return <NoEntries />;
  const headers = [t.weapon, t.grip, t.range, t.damage, t.durability, t.features];
  return (
    <div style={tableFrameStyle}>
      <table aria-label={t.weapons} style={tableStyle}>
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col" className={MUTED_XS} style={headerCellStyle}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weapons.map((weapon, index) => (
            <tr key={index}>
              <td style={cellStyle}>
                <EntryButton kind="weapon" index={index} name={weapon.name} style={{ ...entryNameStyle, fontWeight: 500 }}>
                  {orDash(weapon.name)}
                </EntryButton>
              </td>
              <td style={cellStyle}>{weapon.grip}</td>
              <td style={{ ...cellStyle, ...tabular }}>{orDash(weapon.range)}</td>
              <td style={cellStyle}>{orDash(weapon.damage)}</td>
              <td style={{ ...cellStyle, ...tabular }}>{weapon.durability}</td>
              <td className="text-muted-foreground" style={cellStyle}>
                {orDash(weapon.features)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Inventory({ gear }: { gear: readonly GearItem[] }) {
  if (gear.length === 0) return <NoEntries />;
  return (
    <div>
      {gear.map((item, index) => (
        <div key={index} style={rowLine}>
          <EntryButton kind="item" index={index} name={item.name} style={itemRowStyle}>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{item.name}</span>{" "}
            <span className="text-muted-foreground" style={tabular}>
              ×{item.quantity}
            </span>
          </EntryButton>
        </div>
      ))}
    </div>
  );
}

function NotesSection({ character }: { character: Character }) {
  const t = useTexts().sheet;
  return (
    <ViewSection title={t.notes}>
      <dl className="text-sm" style={notesListStyle}>
        <dt className="text-muted-foreground">{t.weakness}</dt>
        <dd style={wrapStyle}>{orDash(character.weakness)}</dd>
        <dt className="text-muted-foreground">{t.memento}</dt>
        <dd style={wrapStyle}>{orDash(character.memento)}</dd>
      </dl>
      <p className="text-sm" style={{ ...wrapStyle, whiteSpace: "pre-wrap" }}>
        {orDash(character.notes)}
      </p>
    </ViewSection>
  );
}
