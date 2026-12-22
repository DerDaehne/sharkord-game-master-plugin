// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { findSkill, normalizeName, type SkillEntry } from "../../content";
import type { Ability, Character, GearItem, Protection, Skill, Weapon } from "../../contract";
import type { Language, Texts } from "../../texts";
import { useLanguage, useTexts } from "../language";

const MUTED_XS = "text-xs text-muted-foreground";
const cardStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 8, minWidth: 0 };
const layerStyle: CSSProperties = { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 };
const titleStyle: CSSProperties = { fontSize: 16, fontWeight: 600, margin: 0, overflowWrap: "anywhere" };
const lineStyle: CSSProperties = { margin: 0, overflowWrap: "anywhere" };
const valuesStyle: CSSProperties = { display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: "2px 12px", margin: 0, fontVariantNumeric: "tabular-nums" };

export type CardKind = "skill" | "ability" | "weapon" | "armor" | "helmet" | "item";
/** The entry a card shows: its place in the character's list of its kind and the name stored there; armor and helmet have place 0. */
export type CardRef = { characterId: string; kind: CardKind; index: number; name: string };

export const orDash = (text: string) => (text.trim() === "" ? "—" : text);

/** An entry's name as its card shows it. */
export function cardTitle(t: Texts, kind: CardKind, name: string): string {
  return name.trim() || (kind === "skill" ? t.voice.unnamedSkill : t.card.unnamedEntry);
}

function entryAt(character: Character, kind: CardKind, index: number): { name: string } | null | undefined {
  switch (kind) {
    case "skill":
      return character.skills[index];
    case "ability":
      return character.abilities[index];
    case "weapon":
      return character.weapons[index];
    case "armor":
    case "helmet":
      return character[kind];
    case "item":
      return character.gear[index];
  }
}

function isStillThere(character: Character | undefined, card: CardRef): boolean {
  if (character?.id !== card.characterId) return false;
  return entryAt(character, card.kind, card.index)?.name === card.name;
}

const entryKey = ({ kind, index }: Pick<CardRef, "kind" | "index">) => `${kind}-${index}`;
/** Marks the button that opens an entry's card, so the focus finds it again after the list was away. */
export const cardButton = (entry: Pick<CardRef, "kind" | "index">) => ({ "data-card": entryKey(entry) });
/** On the element around a section's heading: the kinds of card opened from that section. */
export const cardSection = (...kinds: CardKind[]) => ({ "data-cards": kinds.join(" ") });

function focusAfterCard(surface: HTMLElement | null, character: Character | undefined, card: CardRef) {
  const button = surface?.querySelector<HTMLElement>(`[data-card="${entryKey(card)}"]`);
  if (button && isStillThere(character, card)) return button.focus();
  const section = surface?.querySelector(`[data-cards~="${card.kind}"]`) ?? surface?.querySelector("[data-cards]");
  const heading = section?.querySelector<HTMLElement>("h2");
  (heading ?? surface)?.focus();
}

export type OpenCard = ReturnType<typeof useOpenCard>;

/**
 * The one open card over a character's entries. It closes once its entry is gone or renamed; another value keeps it.
 * As a layer it takes the list's place, and when it goes, a focus it held goes to the entry's button in `surface`,
 * or to the heading of the entry's section when the entry is gone.
 */
export function useOpenCard(character: Character | undefined, surface: RefObject<HTMLElement | null>, asLayer: boolean) {
  const [opened, setOpened] = useState<CardRef>();
  const open = opened && isStillThere(character, opened) ? opened : undefined;
  if (opened && !open) setOpened(undefined);

  const layer = asLayer ? open : undefined;
  const lastLayer = useRef<CardRef>(undefined);
  const returnsFocus = useRef(false);
  useLayoutEffect(() => {
    const left = lastLayer.current;
    lastLayer.current = layer;
    if (left && !layer && returnsFocus.current) focusAfterCard(surface.current, character, left);
  }, [layer]);

  const back = () => {
    returnsFocus.current = true;
    setOpened(undefined);
  };
  /** Escape closes the card and nothing else; without a card the key goes on. */
  const onEscape = (event: Pick<Event, "preventDefault">) => {
    if (!open) return;
    event.preventDefault();
    if (surface.current?.contains(document.activeElement)) returnsFocus.current = true;
    setOpened(undefined);
  };
  const toggle = (card: CardRef) => setOpened(open && entryKey(open) === entryKey(card) ? undefined : card);
  return { open, layer, returnsFocus, toggle, back, onEscape };
}

/** Where a sheet the host's dialog closes on Escape finds what Escape does to a card inside it. */
export type EscapeRef = RefObject<OpenCard["onEscape"] | undefined>;

export function useEscapeOf(ref: EscapeRef | undefined, onEscape: OpenCard["onEscape"]) {
  useLayoutEffect(() => {
    if (!ref) return;
    ref.current = onEscape;
    return () => {
      ref.current = undefined;
    };
  });
}

type Content = { kind: string[]; values: [label: string, value: ReactNode][]; catalog?: SkillEntry };

function skillContent(t: Texts, language: Language, character: Character, { name, attribute, value, trained }: Skill): Content {
  const catalog = findSkill(name);
  const catalogName = catalog?.name[language];
  const kind = [t.sheet.skill, t.attributes[attribute]];
  if (catalogName && normalizeName(catalogName) !== normalizeName(name)) kind.push(catalogName);
  return {
    kind,
    values: [
      [t.sheet.value, value],
      [t.sheet.attribute, `${t.attributes[attribute]} ${character.attributes[attribute]}`],
      [t.sheet.trained, trained ? <TrainedDot /> : "—"],
    ],
    catalog,
  };
}

function TrainedDot() {
  const t = useTexts().view;
  return (
    <>
      <span aria-hidden="true">●</span>
      <span className="sr-only">{t.trained}</span>
    </>
  );
}

function abilityContent(t: Texts, { kin }: Character, { kind, wpCost }: Ability): Content {
  const isInnateOfKin = kind === "innate" && kin.trim() !== "";
  return { kind: isInnateOfKin ? [t.card.innate, kin.trim()] : [t.card[kind]], values: [[t.pools.wp, orDash(wpCost)]] };
}

function weaponContent({ sheet: t }: Texts, weapon: Weapon): Content {
  return {
    kind: [t.weapon],
    values: [
      [t.grip, weapon.grip],
      [t.range, orDash(weapon.range)],
      [t.damage, orDash(weapon.damage)],
      [t.durability, weapon.durability],
      [t.features, orDash(weapon.features)],
    ],
  };
}

const protectionContent = (t: Texts, slot: "armor" | "helmet", { rating }: Protection): Content => ({ kind: [t.sheet[slot]], values: [[t.card.rating, rating]] });
const itemContent = (t: Texts, { quantity }: GearItem): Content => ({ kind: [t.sheet.item], values: [[t.sheet.quantity, quantity]] });

/** What the card says; the values are the sheet's, only name, text and page come from the catalog. */
function contentOf(t: Texts, language: Language, character: Character, { kind, index }: CardRef): Content {
  switch (kind) {
    case "skill":
      return skillContent(t, language, character, character.skills[index]!);
    case "ability":
      return abilityContent(t, character, character.abilities[index]!);
    case "weapon":
      return weaponContent(t, character.weapons[index]!);
    case "armor":
    case "helmet":
      return protectionContent(t, kind, character[kind]!);
    case "item":
      return itemContent(t, character.gear[index]!);
  }
}

type CardProps = { character: Character; card: CardRef; id?: string; /** the title, where it takes the focus */ titleRef?: RefObject<HTMLHeadingElement | null>; action?: ReactNode };

/** One entry in full: its kind, its values from the sheet, and the catalog's short text and page where there is one. */
export function Card({ character, card, id, titleRef, action }: CardProps) {
  const { language, texts: t } = useLanguage();
  const { kind, values, catalog } = contentOf(t, language, character, card);
  return (
    <div id={id} style={cardStyle}>
      <h3 ref={titleRef} tabIndex={titleRef && -1} style={titleStyle}>
        {cardTitle(t, card.kind, card.name)}
      </h3>
      <p className={MUTED_XS} style={lineStyle}>
        {kind.join(" · ")}
      </p>
      <dl className="text-sm" style={valuesStyle}>
        {values.map(([label, value]) => (
          <div key={label} style={{ display: "contents" }}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd style={lineStyle}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm" style={lineStyle}>
        {catalog ? catalog.text[language] : t.card.noText}
      </p>
      {catalog && (
        <p className={MUTED_XS} style={lineStyle}>
          {t.card.rulebook(catalog.page)}
        </p>
      )}
      {action}
    </div>
  );
}

type CardLayerProps = { cards: OpenCard; character: Character; action?: ReactNode };

/** The open card in the place of the list it was opened from, with the way back above it. */
export function CardLayer({ cards, character, action }: CardLayerProps) {
  const t = useTexts().card;
  const layerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const { returnsFocus } = cards;
  useLayoutEffect(() => {
    const layer = layerRef.current;
    returnsFocus.current = false;
    // The button that opened the card is gone, which leaves the focus on the page's body or on a part around the layer; a focus elsewhere stays.
    if (document.activeElement?.contains(layer)) titleRef.current?.focus();
    return () => {
      if (layer?.contains(document.activeElement)) returnsFocus.current = true;
    };
  }, [returnsFocus]);
  if (!cards.open) return null;
  return (
    <div ref={layerRef} role="region" aria-label={t.title} style={layerStyle}>
      <Button variant="ghost" size="sm" onClick={cards.back}>
        <Chevron direction="left" />
        {t.back}
      </Button>
      <Card character={character} card={cards.open} titleRef={titleRef} action={action} />
    </div>
  );
}

export const Chevron = ({ direction }: { direction: "left" | "right" }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={direction === "left" ? "M10 3.5L5.5 8l4.5 4.5" : "M6 3.5L10.5 8 6 12.5"} />
  </svg>
);
