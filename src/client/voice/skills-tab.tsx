// Deep imports, as on the pages: the ui barrel breaks the type check.
import { Badge } from "@sharkord/ui/src/components/badge";
import { Button } from "@sharkord/ui/src/components/button";
import { Fragment, useId, type CSSProperties } from "react";
import { ABILITY_KINDS, type Ability, type CharacterPatch, type CharacterView, type Pool, type Skill } from "../../contract";
import { useTexts } from "../language";
import { cardTitle, type CardRef } from "../sheet/card";
import { wpCostOf } from "../sheet/controls";
import { abilitiesOf, groupSkills } from "../sheet/view";
import { CardButton, entryKeys, lineStyle, ListSection, lockedStyle, mutedStyle } from "./parts";
import { BaneHint, describedBy, ignoreRepeat, rollName, rollProps, rowBaneStyle, rowEndStyle, useBane, type SkillRollsState } from "./rolls";
import type { TabProps } from "./tabs";
import { WeaponRolls } from "./weapon-rolls";

const subheadingStyle: CSSProperties = { fontSize: 13, fontWeight: 500, margin: "4px 0 0" };
const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 };
const tabularStyle: CSSProperties = { fontVariantNumeric: "tabular-nums" };
const ellipsisStyle: CSSProperties = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" };
const listRowStyle: CSSProperties = { display: "flex", alignItems: "center" };
const skillRowStyle: CSSProperties = { flex: 1, minWidth: 0, justifyContent: "space-between" };
const rowSideStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 6, minWidth: 0 };
const dotStyle: CSSProperties = { width: 6, height: 6, borderRadius: "50%", flexShrink: 0 };
const abilityRowStyle: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, paddingLeft: 12, fontSize: 14 };

export function SkillsTab({ character, rolls, targetId, busy, onChange }: TabProps) {
  return (
    <>
      <SkillList skills={character.skills} conditions={character.conditions} rolls={rolls} targetId={targetId} />
      <AbilityList abilities={character.abilities} wp={character.wp} busy={busy} onChange={onChange} />
    </>
  );
}

type SkillListProps = { skills: Skill[]; conditions: CharacterView["conditions"]; rolls: SkillRollsState; targetId: string };

// Only groups with skills: the flyout has no room for empty ones.
function SkillList({ skills, ...row }: SkillListProps) {
  const texts = useTexts();
  const t = texts.view;
  const groups = groupSkills(skills);
  const keys = entryKeys(skills);
  const titles = { core: t.coreSkills, weapon: t.weaponSkills, secondary: t.secondarySkills };
  return (
    // The groups' headings already say what these are, so the title leaves its line to one more skill.
    <ListSection title={texts.sheet.skills} titleHidden cards={["skill"]}>
      {skills.length === 0 && <p style={{ margin: 0 }}>{texts.voice.noSkills}</p>}
      {(["core", "weapon", "secondary"] as const)
        .filter((group) => groups[group].length > 0)
        .map((group) => (
          <Fragment key={group}>
            <h3 style={subheadingStyle}>{titles[group]}</h3>
            <ul style={listStyle}>
              {groups[group].map(({ skill, index }) => (
                <SkillRow key={keys[index]} skill={skill} index={index} {...row} />
              ))}
            </ul>
          </Fragment>
        ))}
    </ListSection>
  );
}

type SkillRowProps = Omit<SkillListProps, "skills"> & { skill: Skill; index: number };

/** The row rolls the skill and is named after that, its mark and a condition's bane being part of its description; the button at its end opens the card. */
function SkillRow({ skill, index, conditions, rolls, targetId }: SkillRowProps) {
  const t = useTexts();
  const markId = useId();
  const bane = useBane(conditions, skill.attribute);
  const roll = rollProps(skill, index, rolls, targetId);
  return (
    <li style={listRowStyle}>
      <Button
        variant="ghost"
        size="sm"
        aria-label={rollName(t, skill)}
        {...roll}
        aria-describedby={describedBy(targetId, skill.advancement && markId, bane?.id)}
        style={{ ...skillRowStyle, ...roll.style }}
      >
        <span style={rowSideStyle}>
          <span aria-hidden="true" className={skill.trained ? "bg-primary" : undefined} style={dotStyle} />
          <span style={ellipsisStyle}>{cardTitle(t, "skill", skill.name)}</span>
        </span>
        <span style={rowEndStyle}>
          {/* First, so the mark and the value stay where they are. */}
          <BaneHint bane={bane} style={rowBaneStyle} />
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
  const keys = entryKeys(abilities);
  const titles = { innate: t.innateAbilities, heroic: t.heroicAbilities };
  return (
    <ListSection title={texts.sheet.abilities} cards={["ability"]}>
      {ABILITY_KINDS.filter((kind) => abilities.some((ability) => ability.kind === kind)).map((kind) => (
        <Fragment key={kind}>
          <h3 style={subheadingStyle}>{titles[kind]}</h3>
          <ul style={listStyle}>
            {abilitiesOf(kind, abilities).map(({ ability, index }) => (
              <AbilityRow key={keys[index]} index={index} ability={ability} wp={wp} busy={busy} onChange={onChange} />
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
        onKeyDown={ignoreRepeat}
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

// As wide as its text up to the sheet's width, where a long name wraps; the padding gives one line the small button's 32 px.
const cardRollStyle: CSSProperties = { alignSelf: "flex-start", maxWidth: "100%", height: "auto", padding: "6px 12px", whiteSpace: "normal", overflowWrap: "anywhere" };

type CardActionProps = Omit<AbilityCostProps, "ability" | "wp"> & { character: CharacterView; card: CardRef; rolls: SkillRollsState; targetId: string };

// Beside the button, whose filled color would swallow the muted text, or below it where a long name leaves no room.
function SkillCardRoll({ skill, index, conditions, rolls, targetId }: SkillRowProps) {
  const t = useTexts();
  const bane = useBane(conditions, skill.attribute);
  const roll = rollProps(skill, index, rolls, targetId);
  return (
    <div style={lineStyle}>
      <Button size="sm" {...roll} aria-describedby={describedBy(targetId, bane?.id)} style={{ ...cardRollStyle, ...roll.style }}>
        {rollName(t, skill)}
      </Button>
      <BaneHint bane={bane} style={{ flex: "1 0 88px" }} />
    </div>
  );
}

/** What the entry's row does, from its card: the roll, a weapon's attack and damage, or Use for a cost in whole WP. */
export function CardAction({ character, card, rolls, targetId, busy, onChange }: CardActionProps) {
  const t = useTexts();
  if (card.kind === "skill") return <SkillCardRoll skill={character.skills[card.index]!} index={card.index} conditions={character.conditions} rolls={rolls} targetId={targetId} />;
  if (card.kind === "weapon") return <WeaponRolls character={character} index={card.index} rolls={rolls} targetId={targetId} />;
  const cost = card.kind === "ability" ? wpCostOf(character.abilities[card.index]!.wpCost) : undefined;
  if (typeof cost !== "number") return null;
  return <UseButton variant="default" name={card.name} cost={cost} wp={character.wp} busy={busy} onChange={onChange} />;
}
