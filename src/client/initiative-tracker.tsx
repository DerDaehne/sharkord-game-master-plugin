import { useStoreSelector, type TPluginMessageComponentProps } from "@sharkord/plugin-sdk/client";
import type { InitiativeProps } from "../contract";

// The message text lists the same order without the current turn, so this
// component is the only place that says whose turn it is.
export function InitiativeTracker({ props }: TPluginMessageComponentProps) {
  const { round, current, participants } = props as InitiativeProps;
  const ownUserId = useStoreSelector((state) => state.ownUserId);

  return (
    <div style={{ marginTop: 4, color: "var(--foreground)" }}>
      <strong>Round {round}</strong>
      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {participants.map((participant, index) => {
          const onTurn = index === current;
          const own = onTurn && participant.userId !== undefined && participant.userId === ownUserId;
          return (
            <li key={index} style={{ display: "flex", gap: 8, fontWeight: onTurn ? 700 : 400 }}>
              <span aria-hidden style={{ width: 16 }}>
                {onTurn ? "▶" : ""}
              </span>
              <span>{index + 1}.</span>
              <span>{participant.name}</span>
              <span title="Initiative card">(card {participant.card})</span>
              {onTurn && <span>{own ? "Your turn" : "on turn"}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
