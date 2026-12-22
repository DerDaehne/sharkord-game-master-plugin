// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useContext, type CSSProperties } from "react";
import type { CharacterView } from "../../contract";
import { useTexts } from "../language";
import { cardButton, cardTitle, Chevron, orDash } from "../sheet/card";
import { damageBonusText } from "../sheet/view";
import { CardButton, CardOpener, entryKeys, lineStyle, ListSection, mutedStyle } from "./parts";
import type { TabProps } from "./tabs";
import { TurnOrder } from "./turn-order";
import { WeaponRolls } from "./weapon-rolls";

const valuesStyle: CSSProperties = { ...lineStyle, columnGap: 12, rowGap: 0, fontSize: 14, fontVariantNumeric: "tabular-nums" };
// Both on one line, wherever that is.
const protectionsStyle: CSSProperties = { display: "inline-flex", gap: 12 };
// As high as the button in its place with armor on.
const noProtectionStyle: CSSProperties = { lineHeight: "32px" };
const protectionStyle: CSSProperties = { padding: "0 4px", margin: "0 -4px", gap: 4, fontWeight: "inherit" };
const weaponsStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 };
const weaponStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 8px", padding: "6px 0 6px 10px" };
const weaponTextStyle: CSSProperties = { flex: 1, minWidth: 0, overflowWrap: "anywhere" };
// A line of its own over the whole width, below the text and the arrow.
const weaponRollsStyle: CSSProperties = { flex: "1 0 100%", minWidth: 0, paddingRight: 10 };

/** A space where no line ends, so a value stays beside its label. */
const NO_BREAK = "\u00a0";

/** What the character fights with: the values that count for every attack and hit, then each weapon with its attack and damage to roll. */
export function FightTab({ character, rolls, targetId }: TabProps) {
  const t = useTexts().voice;
  const keys = entryKeys(character.weapons);
  return (
    <ListSection title={t.tabs.fight} titleHidden cards={["weapon", "armor", "helmet"]}>
      <TurnOrder />
      <FightValues character={character} />
      {character.weapons.length === 0 && <p style={{ margin: 0 }}>{t.noWeapons}</p>}
      <ul style={weaponsStyle}>
        {character.weapons.map((_, index) => (
          <WeaponBlock key={keys[index]} character={character} index={index} rolls={rolls} targetId={targetId} />
        ))}
      </ul>
    </ListSection>
  );
}

function FightValues({ character }: { character: CharacterView }) {
  const t = useTexts();
  const { movement, damageBonus } = character;
  return (
    <div style={valuesStyle}>
      <span>
        {t.sheet.movement} <b>{movement}</b>
      </span>
      <span>
        {t.sheet.damageBonus(t.attributes.STR)} <b>{damageBonusText(t, damageBonus.STR)}</b> · {t.attributes.AGL} <b>{damageBonusText(t, damageBonus.AGL)}</b>
      </span>
      <span style={protectionsStyle}>
        <ProtectionValue slot="armor" character={character} />
        <ProtectionValue slot="helmet" character={character} />
      </span>
    </div>
  );
}

/** The rating, which opens the card; the piece's name is on the card and in the button's name. */
function ProtectionValue({ slot, character }: { slot: "armor" | "helmet"; character: CharacterView }) {
  const t = useTexts();
  const openCard = useContext(CardOpener);
  const protection = character[slot];
  if (!protection) {
    return (
      <span style={noProtectionStyle}>
        {t.sheet[slot]} <b>—</b>
      </span>
    );
  }
  const { name, rating } = protection;
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={`${t.sheet[slot]} ${rating}, ${t.card.named(cardTitle(t, slot, name))}`}
      style={protectionStyle}
      onClick={() => openCard(slot, 0, name)}
      {...cardButton({ kind: slot, index: 0 })}
    >
      <span>
        {t.sheet[slot]} <b>{rating}</b>
      </span>
      <Chevron direction="right" />
    </Button>
  );
}

function WeaponBlock({ character, index, rolls, targetId }: Pick<TabProps, "character" | "rolls" | "targetId"> & { index: number }) {
  const t = useTexts();
  const { name, damage, range, durability, grip } = character.weapons[index]!;
  const values = [
    [t.sheet.damage, orDash(damage)],
    [t.sheet.range, orDash(range)],
    [t.sheet.durability, durability],
    [t.sheet.grip, grip],
  ];
  return (
    <li className="rounded-md border" style={weaponStyle}>
      <div style={weaponTextStyle}>
        <div style={{ fontWeight: 500 }}>{cardTitle(t, "weapon", name)}</div>
        <div style={mutedStyle}>{values.map(([label, value]) => `${label}${NO_BREAK}${value}`).join(" · ")}</div>
      </div>
      <CardButton kind="weapon" index={index} name={name} />
      <div style={weaponRollsStyle}>
        <WeaponRolls character={character} index={index} rolls={rolls} targetId={targetId} />
      </div>
    </li>
  );
}
