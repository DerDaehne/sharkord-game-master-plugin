// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useId, type CSSProperties } from "react";
import { attackRequirement, bestFittingIndex, findSkill, findWeapon, SKILLS, type SkillKey } from "../../content";
import type { CharacterView } from "../../contract";
import { shownNotation, weaponDamage } from "../../dice/damage";
import type { Language, Texts } from "../../texts";
import { useLanguage } from "../language";
import { cardTitle } from "../sheet/card";
import { INPUT_CLASS, nativeDarkStyle } from "../sheet/fields";
import { groupSkills } from "../sheet/view";
import { columnStyle, lineStyle, mutedStyle } from "./parts";
import { BaneHint, describedBy, lockProps, useBane, type SkillRollsState } from "./rolls";

// As wide as its text up to the row's width, where a long skill name wraps; the padding gives one line the small button's 32 px
// and lets attack and damage stand side by side on a phone.
const rollStyle: CSSProperties = { maxWidth: "100%", height: "auto", padding: "6px 8px", whiteSpace: "normal", overflowWrap: "anywhere" };
// Always as wide as the longest bane an attack can have and as high as the button of the damage, so neither moves when a bane comes or goes:
// 16 + 14 px of text in the 34 px of one line with its padding.
const attackStyle: CSSProperties = { minWidth: 162, minHeight: 34, flexDirection: "column", gap: 0 };
const attackBaneStyle: CSSProperties = { padding: "1px 8px", lineHeight: "16px" };
/** The bane reaches into the button's padding. */
const attackHintStyle: CSSProperties = { margin: "0 -4px" };
const choiceStyle: CSSProperties = { ...nativeDarkStyle, flex: "1 1 8rem", width: "auto", height: 32 };

type WeaponRollsProps = { character: CharacterView; index: number; rolls: SkillRollsState; targetId: string };

/** Attack and damage with the weapon at `index`, each button saying what it rolls; for a weapon the catalog does not know its skill is picked first. */
export function WeaponRolls({ character, index, rolls, targetId }: WeaponRollsProps) {
  const { language, texts: t } = useLanguage();
  const { skills, weapons } = character;
  const weapon = weapons[index]!;
  const isOwn = !findWeapon(weapon.name);
  const picked = isOwn ? rolls.weaponSkills.skillOf(weapon.name) : undefined;
  const requirement = attackRequirement(weapon, picked);
  const skillIndex = requirement && bestFittingIndex(skills, requirement);
  // A picked skill that left the sheet counts as none, as for the server.
  const chosen = skillIndex === undefined ? undefined : picked;
  const notation = weaponDamage(character, weapon, chosen);
  const title = cardTitle(t, "weapon", weapon.name);
  const lock = lockProps(rolls, targetId);
  const bane = useBane(character.conditions, skillIndex === undefined ? undefined : skills[skillIndex]!.attribute);
  const rollButton = (label: string, onClick: () => void, attacks = false) => (
    <Button
      variant="outline"
      size="sm"
      aria-label={`${title}: ${label}`}
      {...lock}
      aria-describedby={describedBy(targetId, attacks && bane?.id)}
      style={{ ...rollStyle, ...(attacks && attackStyle), ...(attacks && bane && attackBaneStyle), ...lock.style }}
      onClick={onClick}
    >
      <span>{label}</span>
      {attacks && <BaneHint bane={bane} style={attackHintStyle} />}
    </Button>
  );
  const attack = () => {
    if (skillIndex === undefined) return isOwn ? null : <span style={mutedStyle}>{missingSkillText(t, language, weapon.name)}</span>;
    const skill = skills[skillIndex]!;
    return rollButton(t.voice.attack(skill.name.trim(), skill.value), () => void rolls.roll(skill, skillIndex), true);
  };
  return (
    <div style={columnStyle}>
      {isOwn && <SkillChoice character={character} title={title} value={chosen} onPick={(skill) => rolls.weaponSkills.pick(weapon.name, skill)} />}
      <div style={lineStyle}>
        {attack()}
        {notation === undefined ? (
          <span style={mutedStyle}>{t.voice.damageUnreadable}</span>
        ) : (
          rollButton(t.voice.damage(shownNotation(notation, language)), () => void rolls.rollDamage(weapon.name, index, isOwn ? skillIndex : undefined))
        )}
      </div>
    </div>
  );
}

function missingSkillText(t: Texts, language: Language, weaponName: string): string {
  const key = findWeapon(weaponName)?.skill;
  const skill = SKILLS.find((candidate) => candidate.key === key);
  return skill ? t.voice.skillMissing(skill.name[language]) : t.voice.strMeleeMissing;
}

type SkillChoiceProps = { character: CharacterView; title: string; value: SkillKey | undefined; onPick: (skill: SkillKey) => void };

/** The weapon skills on the sheet, the better one of two entries for the same. */
function SkillChoice({ character: { skills }, title, value, onPick }: SkillChoiceProps) {
  const { texts: t } = useLanguage();
  const id = useId();
  const options = groupSkills(skills).weapon.flatMap(({ skill, index }) => {
    const { key } = findSkill(skill.name)!;
    return bestFittingIndex(skills, { min: 0, skills: [key] }) === index ? [{ key, label: `${skill.name.trim()} ${skill.value}` }] : [];
  });
  if (options.length === 0) return <p style={mutedStyle}>{t.voice.noWeaponSkills}</p>;
  return (
    <div style={lineStyle}>
      <label htmlFor={id} style={mutedStyle}>
        {t.sheet.skill}
      </label>
      <select id={id} aria-label={`${title}: ${t.sheet.skill}`} value={value ?? ""} className={INPUT_CLASS} style={choiceStyle} onChange={(event) => onPick(event.currentTarget.value)}>
        {/* Only until one is picked: it is no choice to go back to. */}
        {value === undefined && <option value="">{t.voice.pickSkill}</option>}
        {options.map(({ key, label }) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}
