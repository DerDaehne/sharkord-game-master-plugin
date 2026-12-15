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
import {
  CheckField,
  controlLineStyle,
  NumberField,
  RemoveButton,
  rowStyle,
  Section,
  SelectField,
  SheetButton,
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

/** Each attribute next to the condition bound to it, then movement and damage bonuses. */
export function SheetAttributes(props: SheetBlockProps) {
  const { character, onChange } = props;
  return (
    <Section title="Attributes and conditions" props={props}>
      {ATTRIBUTE_KEYS.map((key) => {
        const condition = CONDITION_OF[key];
        return (
          <div key={key} style={rowStyle}>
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
          </div>
        );
      })}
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

export function SheetSkills(props: SheetBlockProps) {
  const { character, onChange } = props;
  const skills = character.skills;
  const change = (index: number, part: Partial<Skill>) => onChange({ skills: skills.with(index, { ...skills[index]!, ...part }) });
  return (
    <Section title="Skills" props={props}>
      {skills.map((skill, index) => (
        <div key={index} style={rowStyle}>
          <TextField path={`skills[${index}].name`} label="Skill" value={skill.name} maxLength={40} onChange={(name) => change(index, { name })} />
          <SelectField
            path={`skills[${index}].attribute`}
            label="Attribute"
            value={skill.attribute}
            options={ATTRIBUTE_KEYS}
            onChange={(attribute) => change(index, { attribute })}
          />
          <span style={{ ...controlLineStyle, fontSize: 13 }}>
            ({skill.attribute} {character.attributes[skill.attribute]})
          </span>
          <NumberField path={`skills[${index}].value`} label="Value" value={skill.value} min={0} max={20} onChange={(value) => change(index, { value })} />
          <CheckField path={`skills[${index}].trained`} label="Trained" checked={skill.trained} onChange={(trained) => change(index, { trained })} />
          <CheckField
            path={`skills[${index}].advancement`}
            label="Advancement"
            checked={skill.advancement}
            onChange={(advancement) => change(index, { advancement })}
          />
          <RemoveButton label={`Remove skill ${index + 1}`} onClick={() => onChange({ skills: skills.toSpliced(index, 1) })} />
        </div>
      ))}
      <SheetButton label="Add skill" onClick={() => onChange({ skills: [...skills, NEW_SKILL] })} />
    </Section>
  );
}

/** Weapons, armor and helmet, gear and coins. */
export function SheetEquipment(props: SheetBlockProps) {
  const { character, onChange } = props;
  return (
    <Section title="Equipment" props={props}>
      <WeaponRows {...props} />
      <div style={rowStyle}>
        <ProtectionFields slot="armor" label="Armor" value={character.armor} onChange={(armor) => onChange({ armor })} />
        <ProtectionFields slot="helmet" label="Helmet" value={character.helmet} onChange={(helmet) => onChange({ helmet })} />
      </div>
      <GearRows {...props} />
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

function WeaponRows({ character, onChange }: SheetBlockProps) {
  const weapons = character.weapons;
  const change = (index: number, part: Partial<Weapon>) => onChange({ weapons: weapons.with(index, { ...weapons[index]!, ...part }) });
  return (
    <>
      {weapons.map((weapon, index) => (
        <div key={index} style={rowStyle}>
          <TextField path={`weapons[${index}].name`} label="Weapon" value={weapon.name} maxLength={40} onChange={(name) => change(index, { name })} />
          <SelectField path={`weapons[${index}].grip`} label="Grip" value={weapon.grip} options={["1h", "2h"]} onChange={(grip) => change(index, { grip })} />
          <TextField path={`weapons[${index}].range`} label="Range" value={weapon.range} maxLength={20} width={70} onChange={(range) => change(index, { range })} />
          <TextField path={`weapons[${index}].damage`} label="Damage" value={weapon.damage} maxLength={20} width={70} onChange={(damage) => change(index, { damage })} />
          <NumberField
            path={`weapons[${index}].durability`}
            label="Durability"
            value={weapon.durability}
            min={0}
            max={99}
            onChange={(durability) => change(index, { durability })}
          />
          <TextField
            path={`weapons[${index}].features`}
            label="Features"
            value={weapon.features}
            maxLength={200}
            width={220}
            onChange={(features) => change(index, { features })}
          />
          <RemoveButton label={`Remove weapon ${index + 1}`} onClick={() => onChange({ weapons: weapons.toSpliced(index, 1) })} />
        </div>
      ))}
      <SheetButton label="Add weapon" onClick={() => onChange({ weapons: [...weapons, NEW_WEAPON] })} />
    </>
  );
}

type ProtectionProps = { slot: "armor" | "helmet"; label: string; value: Protection | null; onChange: (value: Protection | null) => void };

// An empty name means the slot is empty; the rating then has nothing to belong to.
function ProtectionFields({ slot, label, value, onChange }: ProtectionProps) {
  const rating = value?.rating ?? 0;
  return (
    <>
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
    </>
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

/** All blocks in reading order, which is also the tab order. */
export function CharacterSheet(props: SheetBlockProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <SheetHeader {...props} />
      <SheetAttributes {...props} />
      <SheetPools {...props} />
      <SheetSkills {...props} />
      <SheetEquipment {...props} />
      <SheetNotes {...props} />
    </div>
  );
}
