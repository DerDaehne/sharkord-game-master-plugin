// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  bestFitting,
  checkRequirement,
  findArmor,
  findGear,
  findHeroic,
  findSkill,
  findWeapon,
  normalizeName,
  SKILLS,
  type HeroicEntry,
  type Localized,
  type Price,
  type SkillKey,
  type WeaponEntry,
} from "../../content";
import type { Ability, Character, GearItem, Protection, Skill, Weapon } from "../../contract";
import { TEXTS, type Language, type Texts } from "../../texts";
import { useLanguage, useTexts } from "../language";
import { wpCostOf } from "./controls";

const MUTED_XS = "text-xs text-muted-foreground";
const cardStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 8, minWidth: 0 };
const layerStyle: CSSProperties = { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 };
const titleStyle: CSSProperties = { fontSize: 16, fontWeight: 600, margin: 0, overflowWrap: "anywhere" };
const lineStyle: CSSProperties = { margin: 0, overflowWrap: "anywhere" };
const valuesStyle: CSSProperties = { display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: "2px 12px", margin: 0, fontVariantNumeric: "tabular-nums" };

/** "rest" is no entry of the sheet: its card draws itself, see voice/rest-card.tsx. */
export type CardKind = "skill" | "ability" | "weapon" | "armor" | "helmet" | "item" | "rest";
/** The entry a card shows: its place in the character's list of its kind and the name stored there; armor, helmet and rest have place 0. */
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
    case "rest":
      return { name: "" };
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

type Content = { kind: string[]; values: [label: string, value: ReactNode][]; catalog?: { text: Localized; page: number } };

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
      [t.sheet.trained, trained ? <Sign sign="●" word={t.view.trained} /> : "—"],
    ],
    catalog,
  };
}

/** A sign that a screen reader hears as a word. */
const Sign = ({ sign, word }: { sign: string; word: string }) => (
  <>
    <span aria-hidden="true">{sign}</span>
    <span className="sr-only">{word}</span>
  </>
);

type OwnValueProps = { character: Character; /** absent where the sheet has nothing that fits */ value?: string | number; met?: boolean };

/** What the character has where the catalog asks for something: "(Asta: 13 ✓)". */
function OwnValue({ character, value, met }: OwnValueProps) {
  const t = useTexts().card;
  const sign = met ? <Sign sign="✓" word={t.met} /> : <Sign sign="✗" word={t.notMet} />;
  // The parenthesis goes to the next line as a whole; one too long for a line breaks inside, but not between value and sign.
  return (
    <span style={{ display: "inline-block" }}>
      ({character.name.trim() || t.you}:{" "}
      <span style={{ whiteSpace: "nowrap" }}>
        {value ?? "—"}
        {value !== undefined && <> {sign}</>})
      </span>
    </span>
  );
}

const skillName = (key: SkillKey, language: Language) => SKILLS.find((skill) => skill.key === key)!.name[language];

/** What a heroic ability asks for, without the character's own value: "Axes or Swords 12". */
export function requirementText(t: Texts, language: Language, { requirement }: HeroicEntry): string {
  if (!requirement) return t.card.noRequirement;
  if ("anyOf" in requirement) return `${t.card.anySkill[requirement.anyOf]} ${requirement.min}`;
  const names = requirement.skills.map((key) => skillName(key, language));
  return `${new Intl.ListFormat(language, { type: "disjunction" }).format(names)} ${requirement.min}`;
}

function Requirement({ character, ability }: { character: Character; ability: HeroicEntry }) {
  const { language, texts: t } = useLanguage();
  const text = requirementText(t, language, ability);
  const { requirement } = ability;
  // the sheet has no magic schools to hold against the requirement
  if (!requirement || ("anyOf" in requirement && requirement.anyOf === "magicSchool")) return text;
  const { best, met } = checkRequirement(character.skills, ability);
  const isNamed = "skills" in requirement && requirement.skills.length === 1;
  const nameBefore = best && !isNamed ? `${skillName(best.key, language)} ` : "";
  return (
    <>
      {text} <OwnValue character={character} value={best ? `${nameBefore}${best.value}` : undefined} met={met === "yes"} />
    </>
  );
}

function catalogCost(t: Texts, wp: HeroicEntry["wp"]): string {
  if (wp === "none") return "—";
  return wp === "variable" ? t.sheet.variableCost : String(wp);
}

/** Whether the sheet asks for the rulebook's cost: the same points, nothing for nothing, or the same word in any language. */
function isRulebookCost(wpCost: string, wp: HeroicEntry["wp"]): boolean {
  if (wpCostOf(wpCost) === (wp === "none" ? "passive" : wp)) return true;
  return Object.values(TEXTS).some((texts) => catalogCost(texts, wp) === wpCost.trim().toLowerCase());
}

/** The sheet's cost, which counts; beside it the rulebook's where the two differ. */
function AbilityCost({ wpCost, wp }: { wpCost: string; wp: HeroicEntry["wp"] }) {
  const t = useTexts();
  const cost = orDash(wpCost);
  if (isRulebookCost(wpCost, wp)) return cost;
  const inRulebook = typeof wp === "number" ? `${wp} ${t.pools.wp}` : catalogCost(t, wp);
  return (
    <>
      {cost} <span className={MUTED_XS}>{t.card.inRulebook(inRulebook)}</span>
    </>
  );
}

function abilityContent(t: Texts, character: Character, { name, kind, wpCost }: Ability): Content {
  const kin = character.kin.trim();
  // no catalog knows the innate abilities, whatever they are called
  if (kind === "innate") return { kind: kin ? [t.card.innate, kin] : [t.card.innate], values: [[t.pools.wp, orDash(wpCost)]] };
  const catalog = findHeroic(name);
  if (!catalog) return { kind: [t.card.heroic], values: [[t.pools.wp, orDash(wpCost)]] };
  return {
    kind: [t.card.heroic],
    values: [
      [t.pools.wp, <AbilityCost wpCost={wpCost} wp={catalog.wp} />],
      [t.card.requirement, <Requirement character={character} ability={catalog} />],
    ],
    catalog,
  };
}

/** The usual price, the largest coin first: "1 gold 5 silver", and for some goods "12 silver × potency" or "25 gold or more"; a dash for what nobody sells. */
export function priceText(t: Texts, price: Price | null): string {
  if (!price) return "—";
  const kinds = (["gold", "silver", "copper"] as const).filter((coin) => price[coin]);
  const coins = kinds.map((coin) => `${price[coin]} ${t.card.coins[coin]}`).join(" ");
  if (price.perPotency) return t.card.perPotency(coins);
  return price.orMore ? t.card.orMore(coins) : coins;
}

/** The skill a weapon is used with and the character's best value in it: "Bows 14". */
function weaponSkill(language: Language, { skills }: Character, key: SkillKey): string {
  const best = bestFitting(skills, { min: 0, skills: [key] });
  return best ? `${skillName(key, language)} ${best.value}` : skillName(key, language);
}

function Strength({ character, weapon }: { character: Character; weapon: WeaponEntry }) {
  if (weapon.str === null) return "—";
  const own = character.attributes.STR;
  return (
    <>
      {weapon.str} <OwnValue character={character} value={own} met={own >= weapon.str} />
    </>
  );
}

function weaponContent(t: Texts, language: Language, character: Character, weapon: Weapon): Content {
  const catalog = findWeapon(weapon.name);
  const strength: Content["values"] = catalog ? [[t.attributes.STR, <Strength character={character} weapon={catalog} />]] : [];
  const price: Content["values"] = catalog ? [[t.card.price, priceText(t, catalog.price)]] : [];
  return {
    kind: catalog?.skill ? [t.sheet.weapon, weaponSkill(language, character, catalog.skill)] : [t.sheet.weapon],
    values: [
      [t.sheet.grip, weapon.grip],
      ...strength,
      [t.sheet.range, orDash(weapon.range)],
      [t.sheet.damage, orDash(weapon.damage)],
      [t.sheet.durability, weapon.durability],
      ...price,
      [t.sheet.features, orDash(weapon.features)],
    ],
    catalog,
  };
}

function protectionContent(t: Texts, slot: "armor" | "helmet", { name, rating }: Protection): Content {
  const catalog = findArmor(slot, name);
  const price: Content["values"] = catalog ? [[t.card.price, priceText(t, catalog.price)]] : [];
  return { kind: [t.sheet[slot]], values: [[t.card.rating, rating], ...price], catalog };
}

function itemContent(t: Texts, { name, quantity }: GearItem): Content {
  const catalog = findGear(name);
  const price: Content["values"] = catalog ? [[t.card.price, priceText(t, catalog.price)]] : [];
  return { kind: [t.sheet.item], values: [[t.sheet.quantity, quantity], ...price], catalog };
}

/** What the card says; the values are the sheet's, only name, text and page come from the catalog. */
function contentOf(t: Texts, language: Language, character: Character, { kind, index }: CardRef): Content {
  switch (kind) {
    case "skill":
      return skillContent(t, language, character, character.skills[index]!);
    case "ability":
      return abilityContent(t, character, character.abilities[index]!);
    case "weapon":
      return weaponContent(t, language, character, character.weapons[index]!);
    case "armor":
    case "helmet":
      return protectionContent(t, kind, character[kind]!);
    case "item":
      return itemContent(t, character.gear[index]!);
    case "rest":
      return { kind: [], values: [] };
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
  return <CardFrame cards={cards}>{(titleRef) => <Card character={character} card={cards.open!} titleRef={titleRef} action={action} />}</CardFrame>;
}

type CardFrameProps = { cards: OpenCard; /** draws the card; its title takes the focus */ children: (titleRef: RefObject<HTMLHeadingElement | null>) => ReactNode };

/** The way back above a card in the place of a list, and the focus it takes and gives back. */
export function CardFrame({ cards, children }: CardFrameProps) {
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
      {children(titleRef)}
    </div>
  );
}

export const Chevron = ({ direction }: { direction: "left" | "right" }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={direction === "left" ? "M10 3.5L5.5 8l4.5 4.5" : "M6 3.5L10.5 8 6 12.5"} />
  </svg>
);
