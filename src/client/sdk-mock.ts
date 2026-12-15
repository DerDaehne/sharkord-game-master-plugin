import { mock } from "bun:test";
import type { CharacterPush, CharacterView } from "../contract";

/** Stands in for the plugin SDK in client tests; bun test shares this module, so every test file drives the same one. */
export const sdk = {
  ownUserId: 7,
  currentVoiceChannelId: undefined as number | undefined,
  calls: [] as string[],
  /** the handler the most recently rendered component passed to usePush */
  push: (_push: CharacterPush) => {},
  /** settles the pending char.listMine request */
  resolveList: (_list: CharacterView[]) => {},
  /** answers by action name; an action without an entry succeeds with no value */
  answers: {} as Record<string, (payload: unknown) => Promise<unknown>>,
};

// The host's plugin store only exists in the running client.
export function installSdkMock() {
  mock.module("@sharkord/plugin-sdk/client", () => ({
    createCallAction: () => (name: string, payload: unknown) => {
      sdk.calls.push(name);
      if (name === "char.listMine") return new Promise((resolve) => (sdk.resolveList = resolve));
      return sdk.answers[name]?.(payload) ?? Promise.resolve();
    },
    usePush: (handler: (push: CharacterPush) => void) => {
      sdk.push = handler;
    },
    useStoreSelector: <T,>(select: (state: Pick<typeof sdk, "ownUserId" | "currentVoiceChannelId">) => T) => select(sdk),
  }));
}
