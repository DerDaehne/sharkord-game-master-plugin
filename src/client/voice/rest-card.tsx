// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useId, useLayoutEffect, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from "react";
import type { CharacterView, ConditionKey } from "../../contract";
import { shownNotation } from "../../dice/damage";
import { restDice, type RestKind } from "../../dice/rest";
import { useLanguage, useTexts } from "../language";
import { cardButton, CardFrame, type OpenCard } from "../sheet/card";
import { INPUT_CLASS, nativeDarkStyle } from "../sheet/fields";
import { columnStyle, lineStyle, lockedStyle, mutedStyle } from "./parts";
import { CONDITIONS, lockProps, type SkillRollsState } from "./rolls";

const cardStyle: CSSProperties = { ...columnStyle, gap: 8, width: "100%" };
const titleStyle: CSSProperties = { fontSize: 16, fontWeight: 600, margin: 0 };
const blockStyle: CSSProperties = { ...columnStyle, alignItems: "flex-start", padding: "8px 12px", fontSize: 14 };
const buttonStyle: CSSProperties = { maxWidth: "100%", height: "auto", padding: "6px 12px", whiteSpace: "normal" };
// As high with a choice as with the sentence in its place: the button below must not move when the rest heals the last condition.
const conditionLineStyle: CSSProperties = { ...lineStyle, width: "100%", minHeight: 36 };
const choiceStyle: CSSProperties = { ...nativeDarkStyle, flex: "1 1 8rem", width: "auto" };

const REST = { kind: "rest", index: 0, name: "" } as const;

/** Opens the card with the three rests, or closes it. */
export function RestButton({ characterId, cards }: { characterId: string; cards: OpenCard }) {
  const t = useTexts().rest;
  return (
    <Button variant="outline" aria-expanded={cards.open?.kind === "rest"} onClick={() => cards.toggle({ characterId, ...REST })} {...cardButton(REST)}>
      {t.open}
    </Button>
  );
}

type RestCardProps = { cards: OpenCard; character: CharacterView; rolls: SkillRollsState };

/** The three rests in the place of the tab's content; each button says what it rolls. */
export const RestCard = ({ cards, character, rolls }: RestCardProps) => (
  <CardFrame cards={cards}>{(titleRef) => <Rests titleRef={titleRef} character={character} rolls={rolls} />}</CardFrame>
);

function Rests({ titleRef, character, rolls }: Omit<RestCardProps, "cards"> & { titleRef: RefObject<HTMLHeadingElement | null> }) {
  const { language, texts } = useLanguage();
  const t = texts.rest;
  const [targetId, dyingId, pickId] = [useId(), useId(), useId()];
  const [picked, setPicked] = useState<ConditionKey>();
  const [tended, setTended] = useState(false);
  // The button that opened the card is still there and has the focus, with the whole head between it and the card.
  useLayoutEffect(() => titleRef.current?.focus(), [titleRef]);

  const active = CONDITIONS.filter((key) => character.conditions[key]);
  const condition = active.length === 1 ? active[0] : active.find((key) => key === picked);
  const mustPick = active.length > 0 && !condition;
  const dying = character.hp.current === 0;

  const restButton = (rest: RestKind, waits = false) => {
    const dice = restDice({ rest, tended });
    const gives = (["hp", "wp"] as const).flatMap((pool) => (dice[pool] ? `${shownNotation(dice[pool], language)} ${texts.pools[pool]}` : []));
    const { style, ...lock } = lockProps(rolls, [targetId, dying && dyingId, waits && pickId].filter(Boolean).join(" "));
    const blocked = dying || waits;
    // Only the last rest can be taken back, so the second click of a double click does not rest again.
    const onClick = async ({ detail }: MouseEvent) => {
      if (blocked || detail > 1) return;
      const rested = await rolls.rest(rest === "stretch" ? { rest, tended, ...(condition && { condition }) } : { rest });
      if (!rested) return;
      // Being tended to depends on the moment, as boon and bane do; the condition picked is healed, and active again it is a new choice.
      setTended(false);
      setPicked(undefined);
    };
    return (
      <Button variant="outline" size="sm" {...lock} aria-disabled={blocked || lock["aria-disabled"]} style={{ ...buttonStyle, ...(blocked ? lockedStyle : style) }} onClick={onClick}>
        {t.kinds[rest]} · {gives.join(", ") || t.all}
      </Button>
    );
  };

  return (
    <div style={cardStyle}>
      {/* One line for both: on a low window it lets the stretch rest's button show without scrolling. */}
      <div style={{ ...lineStyle, alignItems: "baseline" }}>
        <h3 ref={titleRef} tabIndex={-1} style={titleStyle}>
          {t.open}
        </h3>
        <p id={targetId} style={mutedStyle}>
          {rolls.target ?? texts.voice.noChannel}
        </p>
      </div>
      {dying && (
        <p id={dyingId} style={{ margin: 0 }}>
          {t.dying}
        </p>
      )}
      <Block about={t.about.round}>{restButton("round")}</Block>
      <Block about={t.about.stretch}>
        <ConditionChoice active={active} value={condition} onPick={setPicked} />
        <label style={{ ...lineStyle, flexWrap: "nowrap" }}>
          <input type="checkbox" checked={tended} style={{ ...nativeDarkStyle, width: 16, height: 16, margin: 0, flexShrink: 0 }} onChange={(event) => setTended(event.currentTarget.checked)} />
          {t.tended(`${shownNotation(restDice({ rest: "stretch", tended: true }).hp!, language)} ${texts.pools.hp}`)}
        </label>
        {restButton("stretch", mustPick)}
        {mustPick && (
          <span id={pickId} className="sr-only">
            {t.pickFirst}
          </span>
        )}
      </Block>
      <Block about={t.about.shift}>{restButton("shift")}</Block>
    </div>
  );
}

const Block = ({ about, children }: { about: string; children: ReactNode }) => (
  <div className="rounded-md border bg-card" style={blockStyle}>
    <p style={{ margin: 0 }}>{about}</p>
    {children}
  </div>
);

type ConditionChoiceProps = { active: ConditionKey[]; value: ConditionKey | undefined; onPick: (condition: ConditionKey) => void };

/** Which of the active conditions a stretch rest heals. */
function ConditionChoice({ active, value, onPick }: ConditionChoiceProps) {
  const t = useTexts();
  const id = useId();
  if (active.length === 0) return <p style={{ ...conditionLineStyle, ...mutedStyle }}>{t.rest.noCondition}</p>;
  return (
    <div style={conditionLineStyle}>
      <label htmlFor={id}>{t.rest.condition}</label>
      <select id={id} value={value ?? ""} className={INPUT_CLASS} style={choiceStyle} onChange={(event) => onPick(event.currentTarget.value as ConditionKey)}>
        {/* Only until one is picked: it is no choice to go back to. */}
        {!value && <option value="">{t.rest.pickCondition}</option>}
        {active.map((key) => (
          <option key={key} value={key}>
            {t.conditions[key]}
          </option>
        ))}
      </select>
    </div>
  );
}
