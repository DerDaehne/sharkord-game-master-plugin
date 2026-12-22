import {
  ABILITY_KINDS,
  ATTRIBUTE_KEYS,
  CONDITION_ATTRIBUTE,
  MAX_DEATH_ROLLS,
  type Ability,
  type AttributeKey,
  type ConditionKey,
  type DamageBonus,
  type GearItem,
  type Protection,
  type Skill,
  type Weapon,
} from "../../contract";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { findHeroic, findSkill, HEROIC_ABILITIES, SKILLS, type HeroicEntry, type SkillEntry } from "../../content";
import { LANGUAGES, TEXTS, type Language, type Texts } from "../../texts";
import { useLanguage, useTexts } from "../language";
import { followName, suggestedNames, type Following } from "./catalog-name";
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

export const CONDITION_OF = Object.fromEntries(
  Object.entries(CONDITION_ATTRIBUTE).map(([condition, attribute]) => [attribute, condition]),
) as Record<AttributeKey, ConditionKey>;
const DAMAGE_BONUSES: readonly DamageBonus[] = ["none", "d4", "d6"];

export function SheetHeader(props: SheetBlockProps) {
  const { character, onChange } = props;
  const t = useTexts().sheet;
  return (
    <Section title={t.character} props={props}>
      <div style={rowStyle}>
        <TextField path="name" label={t.name} value={character.name} maxLength={60} onChange={(name) => onChange({ name })} />
        <TextField path="kin" label={t.kin} value={character.kin} maxLength={40} onChange={(kin) => onChange({ kin })} />
        <TextField
          path="profession"
          label={t.profession}
          value={character.profession}
          maxLength={40}
          onChange={(profession) => onChange({ profession })}
        />
        <TextField path="age" label={t.age} value={character.age} maxLength={20} width={90} onChange={(age) => onChange({ age })} />
      </div>
      <div style={rowStyle}>
        <TextField
          path="weakness"
          label={t.weakness}
          value={character.weakness}
          maxLength={200}
          width={320}
          onChange={(weakness) => onChange({ weakness })}
        />
        <TextField
          path="memento"
          label={t.memento}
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
  const t = useTexts();
  const tiles = ATTRIBUTE_KEYS.map((key) => {
    const condition = CONDITION_OF[key];
    return (
      <>
        <NumberField
          path={`attributes.${key}`}
          label={t.attributes[key]}
          value={character.attributes[key]}
          min={3}
          max={18}
          onChange={(value) => onChange({ attributes: { [key]: value } })}
        />
        <CheckField
          path={`conditions.${condition}`}
          label={t.conditions[condition]}
          checked={character.conditions[condition]}
          onChange={(checked) => onChange({ conditions: { [condition]: checked } })}
        />
      </>
    );
  });
  return (
    <Section title={t.sheet.attributesAndConditions} props={props}>
      <SheetTiles tiles={tiles} />
      <div style={rowStyle}>
        <NumberField path="movement" label={t.sheet.movement} value={character.movement} min={0} max={30} onChange={(movement) => onChange({ movement })} />
        {(["STR", "AGL"] as const).map((key) => (
          <SelectField
            key={key}
            path={`damageBonus.${key}`}
            label={t.sheet.damageBonus(t.attributes[key])}
            value={character.damageBonus[key]}
            options={DAMAGE_BONUSES}
            textOf={(bonus) => t.damageBonuses[bonus]}
            onChange={(bonus) => onChange({ damageBonus: { [key]: bonus } })}
          />
        ))}
      </div>
    </Section>
  );
}

export function SheetPools(props: SheetBlockProps) {
  const { character, onChange } = props;
  const t = useTexts();
  const pools = (["hp", "wp"] as const).map((key) => ({ key, label: t.pools[key] }));
  // A refused count keeps its field until the next save or discard, also with HP above 0 in the draft: the error needs its place.
  const refusedCount = Object.keys(props.errors ?? {}).some((path) => path.startsWith("deathRolls."));
  return (
    <Section title={t.sheet.pools} props={props}>
      {pools.map(({ key, label }) => (
        <Fragment key={key}>
          <div style={rowStyle}>
            <NumberField
              path={`${key}.current`}
              label={t.sheet.poolCurrent(label)}
              value={character[key].current}
              min={0}
              max={character[key].max}
              onChange={(current) => onChange({ [key]: { current } })}
            />
            <NumberField
              path={`${key}.max`}
              label={t.sheet.poolMax(label)}
              value={character[key].max}
              min={1}
              max={30}
              onChange={(max) => onChange({ [key]: { max } })}
            />
          </div>
          {key === "hp" && (character.hp.current === 0 || refusedCount) && <DeathRollFields {...props} />}
        </Fragment>
      ))}
    </Section>
  );
}

function DeathRollFields({ character, onChange }: SheetBlockProps) {
  const t = useTexts().deathRolls;
  return (
    <div style={rowStyle}>
      {(["successes", "failures"] as const).map((key) => (
        <NumberField
          key={key}
          path={`deathRolls.${key}`}
          label={t.count[key]}
          value={character.deathRolls[key]}
          min={0}
          max={MAX_DEATH_ROLLS}
          onChange={(count) => onChange({ deathRolls: { [key]: count } })}
        />
      ))}
    </div>
  );
}

/** What a name field takes from its row: the names to offer, and a change that may bring other values along. */
type NameField = { suggestions?: string[]; onChange: (name: string) => void };

const NEW_SKILL: Skill = { name: "", attribute: "STR", value: 0, trained: false, advancement: false };
const SKILL_CATALOG = { entries: SKILLS, find: findSkill };
const SKILL_ATTRIBUTE: Following<SkillEntry, AttributeKey> = {
  find: findSkill,
  valuesOf: ({ attribute }) => [attribute],
  initial: NEW_SKILL.attribute,
};
// Track widths in px, wide enough for each column's control and header in every language.
const skillColumns = (t: Texts["sheet"]) => [
  { header: t.skill, width: 112, grow: true },
  { header: t.attribute, width: 148 },
  { header: t.value, width: 88 },
  { header: t.trained, width: 64 },
  { header: t.advancementShort, width: 48 },
];

/** One field per column of skillColumns; the attribute's value shows beside its select. */
function skillCells(t: Texts, skill: Skill, index: number, attributeValue: number, name: NameField, change: (part: Partial<Skill>) => void) {
  return [
    <TextField path={`skills[${index}].name`} label={t.sheet.skill} value={skill.name} maxLength={40} {...name} />,
    <>
      <SelectField
        path={`skills[${index}].attribute`}
        label={t.sheet.attribute}
        value={skill.attribute}
        options={ATTRIBUTE_KEYS}
        textOf={(attribute) => t.attributes[attribute]}
        onChange={(attribute) => change({ attribute })}
      />
      <ControlText>
        ({t.attributes[skill.attribute]} {attributeValue})
      </ControlText>
    </>,
    <NumberField path={`skills[${index}].value`} label={t.sheet.value} value={skill.value} min={0} max={20} onChange={(value) => change({ value })} />,
    <CheckField path={`skills[${index}].trained`} label={t.sheet.trained} checked={skill.trained} onChange={(trained) => change({ trained })} />,
    <CheckField
      path={`skills[${index}].advancement`}
      label={t.sheet.advancement}
      checked={skill.advancement}
      onChange={(advancement) => change({ advancement })}
    />,
  ];
}

export function SheetSkills(props: SheetBlockProps) {
  const { character, onChange } = props;
  const { language, texts: t } = useLanguage();
  const skills = character.skills;
  const change = (index: number, part: Partial<Skill>) => onChange({ skills: skills.with(index, { ...skills[index]!, ...part }) });
  const nameField = (skill: Skill, index: number): NameField => ({
    suggestions: suggestedNames(SKILL_CATALOG, skills, index, language),
    onChange: (name) => change(index, { name, attribute: followName(SKILL_ATTRIBUTE, skill.name, name, skill.attribute) }),
  });
  const rows = skills.map((skill, index) => ({
    cells: skillCells(t, skill, index, character.attributes[skill.attribute], nameField(skill, index), (part) => change(index, part)),
    removeLabel: t.sheet.removeSkill(index + 1),
    onRemove: () => onChange({ skills: skills.toSpliced(index, 1) }),
  }));
  return (
    <Section title={t.sheet.skills} props={props}>
      <SheetTable label={t.sheet.skills} columns={skillColumns(t.sheet)} rows={rows} />
      <SheetButton label={t.sheet.addSkill} onClick={() => onChange({ skills: [...skills, NEW_SKILL] })} />
    </Section>
  );
}

// Heroic: innate abilities come with the kin, usually one, so an added entry is mostly a heroic one.
const NEW_ABILITY: Ability = { name: "", kind: "heroic", wpCost: "" };
const HEROIC_CATALOG = { entries: HEROIC_ABILITIES, find: findHeroic };

/** An ability's WP cost as the sheet writes it; the word for a variable one counts in every language, as another reader may have filled it in. */
function heroicCost(language: Language): Following<HeroicEntry, string> {
  const word = (of: Language) => TEXTS[of].sheet.variableCost;
  return {
    find: findHeroic,
    valuesOf: ({ wp }) => {
      if (wp === "variable") return [word(language), ...LANGUAGES.map(word)];
      return [wp === "none" ? "" : String(wp)];
    },
    initial: NEW_ABILITY.wpCost,
  };
}

const abilityColumns = (t: Texts["sheet"]) => [
  { header: t.ability, width: 112, grow: true },
  // the select's longest option, the German "Angeborene Fähigkeit", measured 191 px wide; room for wider fonts
  { header: t.kind, width: 200 },
  { header: t.wpCost, width: 88 },
];

/** One field per column of abilityColumns; the kind shows in the user's language and sends its key. */
function abilityCells(t: Texts, ability: Ability, index: number, name: NameField, change: (part: Partial<Ability>) => void) {
  return [
    <TextField path={`abilities[${index}].name`} label={t.sheet.ability} value={ability.name} maxLength={40} {...name} />,
    <SelectField
      path={`abilities[${index}].kind`}
      label={t.sheet.kind}
      value={ability.kind}
      options={ABILITY_KINDS}
      textOf={(kind) => t.abilityKinds[kind]}
      onChange={(kind) => change({ kind })}
    />,
    <TextField path={`abilities[${index}].wpCost`} label={t.sheet.wpCost} value={ability.wpCost} maxLength={20} width={90} onChange={(wpCost) => change({ wpCost })} />,
  ];
}

export function SheetAbilities(props: SheetBlockProps) {
  const { character, onChange } = props;
  const { language, texts: t } = useLanguage();
  const abilities = character.abilities;
  const change = (index: number, part: Partial<Ability>) => onChange({ abilities: abilities.with(index, { ...abilities[index]!, ...part }) });
  const nameField = (ability: Ability, index: number): NameField => {
    // no catalog knows the innate abilities
    if (ability.kind !== "heroic") return { onChange: (name) => change(index, { name }) };
    return {
      suggestions: suggestedNames(HEROIC_CATALOG, abilities, index, language),
      onChange: (name) => change(index, { name, wpCost: followName(heroicCost(language), ability.name, name, ability.wpCost) }),
    };
  };
  const rows = abilities.map((ability, index) => ({
    cells: abilityCells(t, ability, index, nameField(ability, index), (part) => change(index, part)),
    removeLabel: t.sheet.removeAbility(index + 1),
    onRemove: () => onChange({ abilities: abilities.toSpliced(index, 1) }),
  }));
  return (
    <Section title={t.sheet.abilities} props={props}>
      <SheetTable label={t.sheet.abilities} columns={abilityColumns(t.sheet)} rows={rows} />
      <SheetButton label={t.sheet.addAbility} onClick={() => onChange({ abilities: [...abilities, NEW_ABILITY] })} />
    </Section>
  );
}

const subheadingStyle: CSSProperties = { fontSize: 14, fontWeight: 600, margin: "4px 0 0" };
const Subheading = ({ children }: { children: ReactNode }) => <h3 style={subheadingStyle}>{children}</h3>;

/** Weapons, armor and helmet, gear and coins, each under its own sub-heading. */
export function SheetEquipment(props: SheetBlockProps) {
  const { character, onChange } = props;
  const t = useTexts();
  return (
    <Section title={t.sheet.equipment} props={props}>
      <Subheading>{t.sheet.weapons}</Subheading>
      <WeaponRows {...props} />
      <Subheading>{t.sheet.armor}</Subheading>
      <ProtectionFields slot="armor" label={t.sheet.armor} value={character.armor} onChange={(armor) => onChange({ armor })} />
      <ProtectionFields slot="helmet" label={t.sheet.helmet} value={character.helmet} onChange={(helmet) => onChange({ helmet })} />
      <Subheading>{t.sheet.gear}</Subheading>
      <GearRows {...props} />
      <Subheading>{t.sheet.coins}</Subheading>
      <div style={rowStyle}>
        {(["gold", "silver", "copper"] as const).map((coin) => (
          <NumberField
            key={coin}
            path={`coins.${coin}`}
            label={t.coins[coin]}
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

const weaponColumns = (t: Texts["sheet"]) => [
  { header: t.weapon, width: 112, grow: true },
  { header: t.grip, width: 72 },
  { header: t.rangeShort, width: 72 },
  { header: t.damage, width: 72 },
  { header: t.durability, width: 88 },
  { header: t.features, width: 112, grow: true },
];

/** One field per column of weaponColumns; a grip shows as the notation 1h or 2h in every language. */
function weaponCells(t: Texts["sheet"], weapon: Weapon, index: number, change: (part: Partial<Weapon>) => void) {
  return [
    <TextField path={`weapons[${index}].name`} label={t.weapon} value={weapon.name} maxLength={40} onChange={(name) => change({ name })} />,
    <SelectField
      path={`weapons[${index}].grip`}
      label={t.grip}
      value={weapon.grip}
      options={["1h", "2h"]}
      textOf={(grip) => grip}
      onChange={(grip) => change({ grip })}
    />,
    <TextField path={`weapons[${index}].range`} label={t.range} value={weapon.range} maxLength={20} width={70} onChange={(range) => change({ range })} />,
    <TextField path={`weapons[${index}].damage`} label={t.damage} value={weapon.damage} maxLength={20} width={70} onChange={(damage) => change({ damage })} />,
    <NumberField
      path={`weapons[${index}].durability`}
      label={t.durability}
      value={weapon.durability}
      min={0}
      max={99}
      onChange={(durability) => change({ durability })}
    />,
    <TextField
      path={`weapons[${index}].features`}
      label={t.features}
      value={weapon.features}
      maxLength={200}
      width={220}
      onChange={(features) => change({ features })}
    />,
  ];
}

function WeaponRows({ character, onChange }: SheetBlockProps) {
  const t = useTexts().sheet;
  const weapons = character.weapons;
  const change = (index: number, part: Partial<Weapon>) => onChange({ weapons: weapons.with(index, { ...weapons[index]!, ...part }) });
  const rows = weapons.map((weapon, index) => ({
    cells: weaponCells(t, weapon, index, (part) => change(index, part)),
    removeLabel: t.removeWeapon(index + 1),
    onRemove: () => onChange({ weapons: weapons.toSpliced(index, 1) }),
  }));
  return (
    <>
      <SheetTable label={t.weapons} columns={weaponColumns(t)} rows={rows} />
      <SheetButton label={t.addWeapon} onClick={() => onChange({ weapons: [...weapons, NEW_WEAPON] })} />
    </>
  );
}

type ProtectionProps = { slot: "armor" | "helmet"; label: string; value: Protection | null; onChange: (value: Protection | null) => void };

// An empty name means the slot is empty; the rating then has nothing to belong to.
function ProtectionFields({ slot, label, value, onChange }: ProtectionProps) {
  const t = useTexts().sheet;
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
        label={t.rating(label)}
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
  const t = useTexts().sheet;
  const gear = character.gear;
  const change = (index: number, part: Partial<GearItem>) => onChange({ gear: gear.with(index, { ...gear[index]!, ...part }) });
  return (
    <>
      {gear.map((item, index) => (
        <div key={index} style={rowStyle}>
          <TextField path={`gear[${index}].name`} label={t.item} value={item.name} maxLength={60} width={220} onChange={(name) => change(index, { name })} />
          <NumberField
            path={`gear[${index}].quantity`}
            label={t.quantity}
            value={item.quantity}
            min={1}
            max={999}
            onChange={(quantity) => change(index, { quantity })}
          />
          <RemoveButton label={t.removeItem(index + 1)} onClick={() => onChange({ gear: gear.toSpliced(index, 1) })} />
        </div>
      ))}
      <SheetButton label={t.addItem} onClick={() => onChange({ gear: [...gear, NEW_GEAR] })} />
    </>
  );
}

export function SheetNotes(props: SheetBlockProps) {
  const { character, onChange } = props;
  const t = useTexts().sheet;
  return (
    <Section title={t.notes} props={props}>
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
          <SheetAbilities {...props} />
          <SheetEquipment {...props} />
        </div>
      </div>
      <SheetNotes {...props} />
    </div>
  );
}
