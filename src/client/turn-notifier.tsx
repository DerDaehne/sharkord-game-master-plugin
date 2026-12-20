import { useNotify, usePush } from "@sharkord/plugin-sdk/client";
import type { GameMasterContract } from "../contract";
import { useFirstLanguageWrite, useTexts } from "./language";

// Draws nothing; it only has to be mounted for every user so a push can arrive.
// The notification shows only when the user has switched plugin notifications on.
export function TurnNotifier() {
  const notify = useNotify();
  const t = useTexts();
  // Mounted for every user, so the language's first write starts here.
  useFirstLanguageWrite();
  usePush<GameMasterContract>((data) => {
    if (data.type === "yourTurn") notify({ title: t.common.yourTurn, body: t.turn.body(data.name) });
  });
  return null;
}
