import { Button } from "@sharkord/ui/src/components/button";
import { useId, useState, type CSSProperties } from "react";
import { HELP_LINES } from "../help-text";
import { useLanguage, useTexts } from "./language";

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

/** A Help button above the sheet that opens and closes the introduction. */
export function HelpToggle() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const t = useTexts().page;
  return (
    <div style={{ flexBasis: "100%", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
      <Button variant="outline" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
        {t.help}
      </Button>
      {open && <HelpPanel id={panelId} heading={t.help} />}
    </div>
  );
}
