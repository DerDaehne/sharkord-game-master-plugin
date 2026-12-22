import { usePush, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { useEffect, useState, type CSSProperties } from "react";
import type { GameMasterContract } from "../../contract";
import { useCombat, useIsOnTurn } from "../combat-store";
import { InitiativeOrder } from "../initiative-tracker";
import { useTexts } from "../language";

// As wide as what stands below it; the section around it sets the distances.
const orderStyle: CSSProperties = { maxWidth: "none", marginTop: 0 };

/** The initiative order of the combat in the viewer's voice channel, as its card in the chat shows it; nothing without one. */
export function TurnOrder() {
  const combat = useCombat();
  return combat && <InitiativeOrder {...combat} style={orderStyle} />;
}

/** Whether it is the viewer's turn. */
export const useOwnTurn = () => useIsOnTurn(useStoreSelector((store) => store.ownUserId));

/**
 * Says to screen readers when a turn of the viewer begins. The server sends "yourTurn" once per turn, unlike the
 * combat, which also comes with every other change and after a reconnect.
 */
export function TurnAnnouncement() {
  const t = useTexts().common;
  const ownTurn = useOwnTurn();
  const [turn, setTurn] = useState({ count: 0, name: "" });
  usePush<GameMasterContract>((push) => {
    if (push.type === "yourTurn") setTurn(({ count }) => ({ count: count + 1, name: push.name }));
  });
  // Else the next turn would first show this one's name, as the combat arrives before "yourTurn".
  useEffect(() => {
    if (!ownTurn) setTurn(({ count }) => ({ count, name: "" }));
  }, [ownTurn]);
  return (
    <p role="status" className="sr-only">
      {/* A new element per turn: the same words again would not be read out. */}
      {ownTurn && turn.name && <span key={turn.count}>{`${t.yourTurn}: ${turn.name}`}</span>}
    </p>
  );
}
