import type { TPluginMessageComponentProps } from "@sharkord/plugin-sdk/client";
import type { CSSProperties, ReactNode } from "react";
import type { TakenBackMark } from "../contract";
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

// The word stands undimmed before the roll, which stays readable: everyone may still see what was rolled.
const takenBackCardStyle: CSSProperties = { ...cardStyle, borderStyle: "dashed" };
const takenBackRollStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, opacity: 0.55, textDecoration: "line-through" };

function RollCard({ takenBack, children }: TakenBackMark & { children: ReactNode }) {
  const { language, texts: t } = useLanguage();
  if (!takenBack) {
    return (
      <div lang={language} aria-hidden style={cardStyle}>
        {children}
      </div>
    );
  }
  return (
    <div lang={language} aria-hidden style={takenBackCardStyle}>
      <strong>{t.cards.takenBack}</strong>
      <div style={takenBackRollStyle}>{children}</div>
    </div>
  );
}

// The message text names the roller, the notation and the total, so screen readers skip the drawing.
export function DiceRoll({ props }: TPluginMessageComponentProps) {
  // the roll of a rest says which points it gives back
  const { pool, takenBack, ...result } = props as RollResult & Partial<Pick<RestRoll, "pool">> & TakenBackMark;
  const { texts: t } = useLanguage();
  return (
    <RollCard takenBack={takenBack}>
      {pool && <span>{t.pools[pool]}</span>}
      {result.terms.map((term, index) => (
        <Term key={index} term={term} first={index === 0} />
      ))}
      <span>=</span>
      <strong style={{ fontSize: 20, fontVariantNumeric: "tabular-nums" }}>{result.total}</strong>
    </RollCard>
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
  const result = props as CheckResult & TakenBackMark;
  const twoDice = result.rolls.length > 1;
  const { texts: t } = useLanguage();
  return (
    <RollCard takenBack={result.takenBack}>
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
    </RollCard>
  );
}
