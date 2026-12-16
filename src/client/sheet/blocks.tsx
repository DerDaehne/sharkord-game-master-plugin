import {
  ATTRIBUTE_KEYS,
  CONDITION_ATTRIBUTE,
  type AttributeKey,
  type ConditionKey,
  type DamageBonus,
  type GearItem,
  type Protection,
  type Skill,
  type Weapon,
} from "../../contract";
import type { CSSProperties, ReactNode } from "react";
import {
  CheckField,
  ControlText,
  NumberField,
  RemoveButton,
  rowStyle,
  Section,
  SelectField,
  SheetButton,
  SheetTable,
  SheetTiles,
  TextAreaField,
  TextField,
  type SheetBlockProps,
} from "./fields";

const CONDITION_OF = Object.fromEntries(
  Object.entries(CONDITION_ATTRIBUTE).map(([condition, attribute]) => [attribute, condition]),
) as Record<AttributeKey, ConditionKey>;
const DAMAGE_BONUSES: readonly DamageBonus[] = ["none", "d4", "d6"];
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function SheetHeader(props: SheetBlockProps) {
  const { character, onChange } = props;
  return (
    <Section title="Character" props={props}>
      <div style={rowStyle}>
        <TextField path="name" label="Name" value={character.name} maxLength={60} onChange={(name) => onChange({ name })} />
        <TextField path="kin" label="Kin" value={character.kin} maxLength={40} onChange={(kin) => onChange({ kin })} />
        <TextField
          path="profession"
          label="Profession"
          value={character.profession}
          maxLength={40}
          onChange={(profession) => onChange({ profession })}
        />
        <TextField path="age" label="Age" value={character.age} maxLength={20} width={90} onChange={(age) => onChange({ age })} />
      </div>
      <div style={rowStyle}>
        <TextField
          path="weakness"
          label="Weakness"
          value={character.weakness}
          maxLength={200}
          width={320}
          onChange={(weakness) => onChange({ weakness })}
        />
        <TextField
          path="memento"
          label="Memento"
          value={character.memento}
          maxLength={200}
          width={320}
          onChange={(memento) => onChange({ memento })}
        />
      </div>
    </Section>
  );
}

/** Each attribute in a tile with the condition bound to it, then movement and damage bonuses. */
export function SheetAttributes(props: SheetBlockProps) {
  const { character, onChange } = props;
  const tiles = ATTRIBUTE_KEYS.map((key) => {
    const condition = CONDITION_OF[key];
    return (
      <>
        <NumberField
          path={`attributes.${key}`}
          label={key}
          value={character.attributes[key]}
          min={3}
          max={18}
          onChange={(value) => onChange({ attributes: { [key]: value } })}
        />
        <CheckField
          path={`conditions.${condition}`}
          label={capitalize(condition)}
          checked={character.conditions[condition]}
          onChange={(checked) => onChange({ conditions: { [condition]: checked } })}
        />
      </>
    );
  });
  return (
    <Section title="Attributes and conditions" props={props}>
      <SheetTiles tiles={tiles} />
      <div style={rowStyle}>
        <NumberField path="movement" label="Movement" value={character.movement} min={0} max={30} onChange={(movement) => onChange({ movement })} />
        {(["STR", "AGL"] as const).map((key) => (
          <SelectField
            key={key}
            path={`damageBonus.${key}`}
            label={`Damage bonus ${key}`}
            value={character.damageBonus[key]}
            options={DAMAGE_BONUSES}
            onChange={(bonus) => onChange({ damageBonus: { [key]: bonus } })}
          />
        ))}
      </div>
    </Section>
  );
}

export function SheetPools(props: SheetBlockProps) {
  const { character, onChange } = props;
  const pools = [
    { key: "hp", label: "HP" },
    { key: "wp", label: "WP" },
  ] as const;
  return (
    <Section title="Hit points and willpower" props={props}>
      {pools.map(({ key, label }) => (
        <div key={key} style={rowStyle}>
          <NumberField
            path={`${key}.current`}
            label={`${label} current`}
            value={character[key].current}
            min={0}
            max={character[key].max}
            onChange={(current) => onChange({ [key]: { current } })}
          />
          <NumberField
            path={`${key}.max`}
            label={`${label} max`}
            value={character[key].max}
            min={1}
            max={30}
            onChange={(max) => onChange({ [key]: { max } })}
          />
        </div>
      ))}
    </Section>
  );
}

const NEW_SKILL: Skill = { name: "", attribute: "STR", value: 0, trained: false, advancement: false };
// Track widths in px, wide enough for each column's control and header.
const SKILL_COLUMNS = [
  { header: "Skill", width: 112, grow: true },
  { header: "Attribute", width: 148 },
  { header: "Value", width: 88 },
  { header: "Trained", width: 64 },
  { header: "Adv.", width: 48 },
];

/** One field per column of SKILL_COLUMNS; the attribute's value shows beside its select. */
function skillCells(skill: Skill, index: number, attributeValue: number, change: (part: Partial<Skill>) => void) {
  return [
    <TextField path={`skills[${index}].name`} label="Skill" value={skill.name} maxLength={40} onChange={(name) => change({ name })} />,
    <>
      <SelectField
        path={`skills[${index}].attribute`}
        label="Attribute"
        value={skill.attribute}
        options={ATTRIBUTE_KEYS}
        onChange={(attribute) => change({ attribute })}
      />
      <ControlText>
        ({skill.attribute} {attributeValue})
      </ControlText>
    </>,
    <NumberField path={`skills[${index}].value`} label="Value" value={skill.value} min={0} max={20} onChange={(value) => change({ value })} />,
    <CheckField path={`skills[${index}].trained`} label="Trained" checked={skill.trained} onChange={(trained) => change({ trained })} />,
    <CheckField path={`skills[${index}].advancement`} label="Advancement" checked={skill.advancement} onChange={(advancement) => change({ advancement })} />,
  ];
}

export function SheetSkills(props: SheetBlockProps) {
  const { character, onChange } = props;
  const skills = character.skills;
  const change = (index: number, part: Partial<Skill>) => onChange({ skills: skills.with(index, { ...skills[index]!, ...part }) });
  const rows = skills.map((skill, index) => ({
    cells: skillCells(skill, index, character.attributes[skill.attribute], (part) => change(index, part)),
    removeLabel: `Remove skill ${index + 1}`,
    onRemove: () => onChange({ skills: skills.toSpliced(index, 1) }),
  }));
  return (
    <Section title="Skills" props={props}>
      <SheetTable label="Skills" columns={SKILL_COLUMNS} rows={rows} />
      <SheetButton label="Add skill" onClick={() => onChange({ skills: [...skills, NEW_SKILL] })} />
    </Section>
  );
}

const subheadingStyle: CSSProperties = { fontSize: 14, fontWeight: 600, margin: "4px 0 0" };
const Subheading = ({ children }: { children: ReactNode }) => <h3 style={subheadingStyle}>{children}</h3>;

/** Weapons, armor and helmet, gear and coins, each under its own sub-heading. */
export function SheetEquipment(props: SheetBlockProps) {
  const { character, onChange } = props;
  return (
    <Section title="Equipment" props={props}>
      <Subheading>Weapons</Subheading>
      <WeaponRows {...props} />
      <Subheading>Armor</Subheading>
      <ProtectionFields slot="armor" label="Armor" value={character.armor} onChange={(armor) => onChange({ armor })} />
      <ProtectionFields slot="helmet" label="Helmet" value={character.helmet} onChange={(helmet) => onChange({ helmet })} />
      <Subheading>Gear</Subheading>
      <GearRows {...props} />
      <Subheading>Coins</Subheading>
      <div style={rowStyle}>
        {(["gold", "silver", "copper"] as const).map((coin) => (
          <NumberField
            key={coin}
            path={`coins.${coin}`}
            label={capitalize(coin)}
            value={character.coins[coin]}
            min={0}
            max={99_999}
            onChange={(value) => onChange({ coins: { [coin]: value } })}
          />
        ))}
      </div>
    </Section>
  );
}

const NEW_WEAPON: Weapon = { name: "", grip: "1h", range: "", damage: "", durability: 0, features: "" };

const WEAPON_COLUMNS = [
  { header: "Weapon", width: 112, grow: true },
  { header: "Grip", width: 72 },
  { header: "Range", width: 72 },
  { header: "Damage", width: 72 },
  { header: "Durability", width: 88 },
  { header: "Features", width: 112, grow: true },
];

/** One field per column of WEAPON_COLUMNS. */
function weaponCells(weapon: Weapon, index: number, change: (part: Partial<Weapon>) => void) {
  return [
    <TextField path={`weapons[${index}].name`} label="Weapon" value={weapon.name} maxLength={40} onChange={(name) => change({ name })} />,
    <SelectField path={`weapons[${index}].grip`} label="Grip" value={weapon.grip} options={["1h", "2h"]} onChange={(grip) => change({ grip })} />,
    <TextField path={`weapons[${index}].range`} label="Range" value={weapon.range} maxLength={20} width={70} onChange={(range) => change({ range })} />,
    <TextField path={`weapons[${index}].damage`} label="Damage" value={weapon.damage} maxLength={20} width={70} onChange={(damage) => change({ damage })} />,
    <NumberField
      path={`weapons[${index}].durability`}
      label="Durability"
      value={weapon.durability}
      min={0}
      max={99}
      onChange={(durability) => change({ durability })}
    />,
    <TextField
      path={`weapons[${index}].features`}
      label="Features"
      value={weapon.features}
      maxLength={200}
      width={220}
      onChange={(features) => change({ features })}
    />,
  ];
}

function WeaponRows({ character, onChange }: SheetBlockProps) {
  const weapons = character.weapons;
  const change = (index: number, part: Partial<Weapon>) => onChange({ weapons: weapons.with(index, { ...weapons[index]!, ...part }) });
  const rows = weapons.map((weapon, index) => ({
    cells: weaponCells(weapon, index, (part) => change(index, part)),
    removeLabel: `Remove weapon ${index + 1}`,
    onRemove: () => onChange({ weapons: weapons.toSpliced(index, 1) }),
  }));
  return (
    <>
      <SheetTable label="Weapons" columns={WEAPON_COLUMNS} rows={rows} />
      <SheetButton label="Add weapon" onClick={() => onChange({ weapons: [...weapons, NEW_WEAPON] })} />
    </>
  );
}

type ProtectionProps = { slot: "armor" | "helmet"; label: string; value: Protection | null; onChange: (value: Protection | null) => void };

// An empty name means the slot is empty; the rating then has nothing to belong to.
function ProtectionFields({ slot, label, value, onChange }: ProtectionProps) {
  const rating = value?.rating ?? 0;
  return (
    <div style={rowStyle}>
      <TextField
        path={`${slot}.name`}
        label={label}
        value={value?.name ?? ""}
        maxLength={40}
        onChange={(name) => onChange(name === "" ? null : { name, rating })}
      />
      <NumberField
        path={`${slot}.rating`}
        label={`${label} rating`}
        value={rating}
        min={0}
        max={20}
        readOnly={!value}
        onChange={(newRating) => value && onChange({ ...value, rating: newRating })}
      />
    </div>
  );
}

const NEW_GEAR: GearItem = { name: "", quantity: 1 };

function GearRows({ character, onChange }: SheetBlockProps) {
  const gear = character.gear;
  const change = (index: number, part: Partial<GearItem>) => onChange({ gear: gear.with(index, { ...gear[index]!, ...part }) });
  return (
    <>
      {gear.map((item, index) => (
        <div key={index} style={rowStyle}>
          <TextField path={`gear[${index}].name`} label="Item" value={item.name} maxLength={60} width={220} onChange={(name) => change(index, { name })} />
          <NumberField
            path={`gear[${index}].quantity`}
            label="Quantity"
            value={item.quantity}
            min={1}
            max={999}
            onChange={(quantity) => change(index, { quantity })}
          />
          <RemoveButton label={`Remove item ${index + 1}`} onClick={() => onChange({ gear: gear.toSpliced(index, 1) })} />
        </div>
      ))}
      <SheetButton label="Add item" onClick={() => onChange({ gear: [...gear, NEW_GEAR] })} />
    </>
  );
}

export function SheetNotes(props: SheetBlockProps) {
  const { character, onChange } = props;
  return (
    <Section title="Notes" props={props}>
      <TextAreaField path="notes" value={character.notes} maxLength={4000} onChange={(notes) => onChange({ notes })} />
    </Section>
  );
}

const stackStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 12 };
// Side by side once both fit their basis, one under the other below that; the DOM order stays the reading order.
const columnsStyle: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" };
// Room for three attribute tiles at their minimum width inside a section.
const leftColumnStyle: CSSProperties = { ...stackStyle, flexGrow: 1, flexShrink: 1, flexBasis: 410, minWidth: 0 };
// Room for the weapons table as rows, the widest table here, inside a section: two columns only once it fits.
const rightColumnStyle: CSSProperties = { ...stackStyle, flexGrow: 2, flexShrink: 1, flexBasis: 690, minWidth: 0 };

/** All blocks in reading order, which is also the tab order. */
export function CharacterSheet(props: SheetBlockProps) {
  return (
    <div style={stackStyle}>
      <SheetHeader {...props} />
      <div style={columnsStyle}>
        <div style={leftColumnStyle}>
          <SheetAttributes {...props} />
          <SheetPools {...props} />
        </div>
        <div style={rightColumnStyle}>
          <SheetSkills {...props} />
          <SheetEquipment {...props} />
        </div>
      </div>
      <SheetNotes {...props} />
    </div>
  );
}
