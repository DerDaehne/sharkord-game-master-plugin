import type { TPluginMessageComponentProps } from "@sharkord/plugin-sdk/client";
import type { RolledTerm, RollResult } from "../dice/dice";

const dieStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: 28,
  height: 28,
  padding: "0 4px",
  borderRadius: 6,
  border: "2px solid var(--border)",
  background: "var(--muted)",
  fontWeight: 600,
};

// The message text says the same, so screen readers skip the drawing.
export function DiceRoll({ props }: TPluginMessageComponentProps) {
  const result = props as RollResult;
  return (
    <div
      aria-hidden
      style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 4, color: "var(--foreground)" }}
    >
      {result.terms.map((term, index) => (
        <Term key={index} term={term} first={index === 0} />
      ))}
      <span>=</span>
      <strong style={{ fontSize: 20 }}>{result.total}</strong>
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
