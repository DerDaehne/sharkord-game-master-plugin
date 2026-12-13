import { createCallAction } from "@sharkord/plugin-sdk/client";
import { useEffect, useState } from "react";
import type { GameMasterContract } from "../contract";

const callAction = createCallAction<GameMasterContract>();

export function DragonbanePage() {
  const [reply, setReply] = useState("waiting for the server");

  useEffect(() => {
    callAction("ping").then(setReply, (error: unknown) => setReply(`ping failed: ${String(error)}`));
  }, []);

  return (
    <div style={{ padding: 16, color: "var(--foreground)" }}>
      <h1 style={{ fontSize: 20, fontWeight: 600 }}>Dragonbane</h1>
      <p>
        Server answer to ping: <strong>{reply}</strong>
      </p>
    </div>
  );
}
