import { useId, type CSSProperties } from "react";
import { HELP_LINES } from "../help-text";
import { useLanguage } from "./language";

const paragraphStyle: CSSProperties = { margin: 0 };

/** The introduction, one paragraph per sentence of the shared help text in the user's language. */
export function HelpPanel({ heading, id }: { heading: string; id?: string }) {
  const headingId = useId();
  const { language } = useLanguage();
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className="rounded-xl border bg-card"
      style={{ width: "100%", maxWidth: 420, padding: 24, display: "flex", flexDirection: "column", gap: 8 }}
    >
      <h2 id={headingId} style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>
        {heading}
      </h2>
      {HELP_LINES[language].map((line) => (
        <p key={line} style={paragraphStyle}>
          {line}
        </p>
      ))}
    </section>
  );
}
