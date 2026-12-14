// Shared by server and client; PluginContext<C> and createCallAction<C> check
// it against TPluginContract.
export type GameMasterContract = {
  actions: {
    ping: { payload: void; response: string };
    roll: { payload: RollPayload; response: void };
  };
  commands: {
    roll: { args: RollArgs; response: void };
  };
};

export type RollPayload = { kind: "dice"; notation: string };

/** The notation's space-separated parts; `extra` only catches a fifth one. */
export type RollArgs = { term?: string; part2?: string; part3?: string; part4?: string; extra?: string };

/** Name of the message component that draws a roll's dice. */
export const DICE_ROLL_COMPONENT = "dice-roll";
