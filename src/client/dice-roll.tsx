import type { TPluginMessageComponentProps } from "@sharkord/plugin-sdk/client";
import type { RolledTerm, RollResult } from "../dice/dice";
import { chatCardStyle } from "./chat-card";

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
  const result = props as RollResult;
  return (
    <div
      aria-hidden
      style={{ ...chatCardStyle, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, width: "fit-content", maxWidth: "100%", padding: "6px 12px" }}
    >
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
