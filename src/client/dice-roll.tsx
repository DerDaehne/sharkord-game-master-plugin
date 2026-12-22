import type { TPluginMessageComponentProps } from "@sharkord/plugin-sdk/client";
import type { CSSProperties } from "react";
import type { CheckOutcome, CheckResult } from "../dice/check";
import type { RolledTerm, RollResult } from "../dice/dice";
import type { RestRoll } from "../dice/rest";
import { chatCardStyle } from "./chat-card";
import { useLanguage } from "./language";

const cardStyle: CSSProperties = {
  ...chatCardStyle,
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 6,
  width: "fit-content",
  maxWidth: "100%",
  padding: "6px 12px",
};

const dieStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: 28,
  height: 28,
  padding: "0 4px",
  borderRadius: "calc(var(--radius) - 2px)",
  border: "1px solid var(--border)",
  background: "var(--background)",
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
};

// The message text names the roller, the notation and the total, so screen readers skip the drawing.
export function DiceRoll({ props }: TPluginMessageComponentProps) {
  // the roll of a rest says which points it gives back
  const { pool, ...result } = props as RollResult & Partial<Pick<RestRoll, "pool">>;
  const { language, texts: t } = useLanguage();
  return (
    <div lang={language} aria-hidden style={cardStyle}>
      {pool && <span>{t.pools[pool]}</span>}
      {result.terms.map((term, index) => (
        <Term key={index} term={term} first={index === 0} />
      ))}
      <span>=</span>
      <strong style={{ fontSize: 20, fontVariantNumeric: "tabular-nums" }}>{result.total}</strong>
    </div>
  );
}

function Term({ term, first }: { term: RolledTerm; first: boolean }) {
  const negative = term.kind === "dice" ? term.sign < 0 : term.value < 0;
  const sign = negative ? "−" : "+";
  return (
    <>
      {(negative || !first) && <span>{sign}</span>}
      {term.kind === "modifier" ? (
        <span>{Math.abs(term.value)}</span>
      ) : (
        term.rolls.map((face, index) => (
          <span key={index} title={`d${term.sides}`} style={dieStyle}>
            {face}
          </span>
        ))
      )}
    </>
  );
}

/** Dragon and demon also stand out by colour; the word says the same for everyone. */
const OUTCOME_BORDER: Record<CheckOutcome, string> = {
  success: "transparent",
  failure: "transparent",
  dragon: "var(--primary)",
  demon: "var(--destructive)",
};

// The message text names the roller, the value, the dice and the outcome, so screen readers skip the drawing.
export function CheckRoll({ props }: TPluginMessageComponentProps) {
  const result = props as CheckResult;
  const twoDice = result.rolls.length > 1;
  const { language, texts: t } = useLanguage();
  return (
    <div lang={language} aria-hidden style={cardStyle}>
      {result.rolls.map((face, index) => {
        const kept = index === result.keptIndex;
        return (
          <span key={index} title={twoDice ? (kept ? t.cards.kept : t.cards.notKept) : "d20"} style={kept ? dieStyle : { ...dieStyle, opacity: 0.5 }}>
            {face}
          </span>
        );
      })}
      <span>≤ {result.value}</span>
      <strong
        style={{
          padding: "1px 8px",
          borderRadius: "calc(var(--radius) - 2px)",
          borderWidth: 2,
          borderStyle: "solid",
          borderColor: OUTCOME_BORDER[result.outcome],
        }}
      >
        {t.outcomes[result.outcome]}
      </strong>
    </div>
  );
}
