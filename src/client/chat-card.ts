import type { CSSProperties } from "react";

/** The frame of the plugin's chat cards, after the host's Card with a quieter background. */
export const chatCardStyle: CSSProperties = {
  marginTop: 4,
  border: "1px solid var(--border)",
  borderRadius: "calc(var(--radius) + 4px)",
  background: "var(--muted)",
  color: "var(--foreground)",
};
