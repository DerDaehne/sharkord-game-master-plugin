import { useNotify, usePush } from "@sharkord/plugin-sdk/client";
import type { GameMasterContract } from "../contract";

// Draws nothing; it only has to be mounted for every user so a push can arrive.
// The notification shows only when the user has switched plugin notifications on.
export function TurnNotifier() {
  const notify = useNotify();
  usePush<GameMasterContract>((data) => {
    if (data.type === "yourTurn") notify({ title: "Your turn", body: `${data.name} is up in the initiative order` });
  });
  return null;
}
