import { useStoreSelector, type TPluginMessageComponentProps } from "@sharkord/plugin-sdk/client";
import type { CSSProperties } from "react";
import type { InitiativeProps } from "../contract";
import { chatCardStyle } from "./chat-card";
import { useLanguage } from "./language";

// U+25B8 has no emoji form; U+25B6 has one, and browsers drew it as a coloured emoji box.
const TURN_MARKER = "▸";

const rowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "10px 18px minmax(0, 1fr) auto",
  alignItems: "center",
  columnGap: 6,
  minHeight: 28,
  padding: "0 8px",
  borderRadius: "calc(var(--radius) - 2px)",
};
// --accent equals --muted in the host themes, so the current row is tinted with --primary instead.
const currentRowStyle: CSSProperties = { ...rowStyle, background: "color-mix(in oklch, var(--primary) 12%, transparent)" };
const smallNumberStyle: CSSProperties = { color: "var(--muted-foreground)", fontSize: 12, fontVariantNumeric: "tabular-nums", textAlign: "right" };
const badgeStyle: CSSProperties = {
  borderRadius: 9999,
  padding: "0 8px",
  fontSize: 12,
  lineHeight: "20px",
  fontWeight: 500,
  whiteSpace: "nowrap",
  background: "var(--primary)",
  color: "var(--primary-foreground)",
};

/** The card under the tracker message, whose text only names the round and whose turn it is. */
export const InitiativeTracker = ({ props }: TPluginMessageComponentProps) => <InitiativeOrder {...(props as InitiativeProps)} />;

/** The whole initiative order, in the chat and in the voice sheet; `style` fits its frame to the place. */
export function InitiativeOrder({ round, current, participants, style }: InitiativeProps & { style?: CSSProperties }) {
  const ownUserId = useStoreSelector((state) => state.ownUserId);
  const { language, texts: t } = useLanguage();

  return (
    <div lang={language} style={{ ...chatCardStyle, width: "100%", maxWidth: 360, padding: "6px 4px", fontSize: 14, ...style }}>
      <div style={{ ...rowStyle, minHeight: 24 }}>
        <strong style={{ gridColumn: "1 / 4" }}>{t.cards.round(round)}</strong>
        <span aria-hidden style={smallNumberStyle}>
          {t.cards.card}
        </span>
      </div>
      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {participants.map((participant, index) => {
          const onTurn = index === current;
          const own = participant.userId !== undefined && participant.userId === ownUserId;
          return (
            <li key={index} aria-current={onTurn ? "step" : undefined} style={onTurn ? currentRowStyle : rowStyle}>
              <span aria-hidden style={{ color: "var(--primary)" }}>
                {onTurn ? TURN_MARKER : ""}
              </span>
              <span style={smallNumberStyle}>{index + 1}</span>
              <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: onTurn ? 600 : 400 }}>
                  {participant.name}
                </span>
                {onTurn && <span style={badgeStyle}>{own ? t.common.yourTurn : t.cards.onTurn}</span>}
              </span>
              <span style={smallNumberStyle}>
                <span className="sr-only">{t.cards.cardLower} </span>
                {participant.card}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
