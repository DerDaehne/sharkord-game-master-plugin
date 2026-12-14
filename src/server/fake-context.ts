import type { PluginContext, TInvokerContext } from "@sharkord/plugin-sdk";
import type { CharacterPush, GameMasterContract } from "../contract";

// The host's limits, from packages/shared/src/plugins/primitives.ts of the
// pinned Sharkord commit; the SDK does not export them.
const PUSH_MAX_BYTES = 65_536;
const STORAGE_KEY_MAX_LENGTH = 256;
const STORAGE_LIST_MAX_LIMIT = 1000;

type Handler = (invoker: TInvokerContext, payload: unknown) => Promise<unknown>;
type EventHandler = (payload: unknown) => void | Promise<void>;
export type SentPush = { to: "users"; userIds: number[]; data: CharacterPush } | { to: "voice"; channelId: number; data: CharacterPush };
export type FakeUser = { id: number; roleIds: number[] };

export type FakeOptions = {
  users: FakeUser[];
  gmRole: number;
  /** voice channels with a live runtime and who is connected */
  voice?: Map<number, number[]>;
  /** each storage read and write waits a moment, so concurrent requests interleave */
  slowStorage?: boolean;
};

const DEFAULT_LIST_LIMIT = 100;
const pause = () => new Promise((resolve) => setTimeout(resolve, 1));

/** A PluginContext that behaves like the host where the character actions depend on it. */
export function fakeContext(options: FakeOptions) {
  const actions = new Map<string, Handler>();
  const events = new Map<string, EventHandler>();
  const stored = new Map<string, string>();
  const pushes: SentPush[] = [];
  const errors: string[] = [];
  const settings = { gmRole: options.gmRole };
  const voice = options.voice ?? new Map<number, number[]>();
  const wait = options.slowStorage ? pause : async () => {};
  const checkKey = (key: string) => {
    if (key.length < 1 || key.length > STORAGE_KEY_MAX_LENGTH) throw new Error("Storage keys must be between 1 and 256 characters.");
  };

  const storage = {
    get: async (key: string) => {
      checkKey(key);
      await wait();
      const value = stored.get(key);
      return value === undefined ? undefined : JSON.parse(value);
    },
    set: async (key: string, value: unknown) => {
      checkKey(key);
      await wait();
      stored.set(key, JSON.stringify(value));
    },
    delete: async (key: string) => {
      checkKey(key);
      await wait();
      stored.delete(key);
    },
    list: async ({ prefix = "", limit = DEFAULT_LIST_LIMIT, after }: { prefix?: string; limit?: number; after?: string } = {}) => {
      if (limit < 1 || limit > STORAGE_LIST_MAX_LIMIT) throw new Error("The limit must be between 1 and 1000.");
      return [...stored.keys()]
        .filter((key) => key.startsWith(prefix) && (after === undefined || key > after))
        .sort()
        .slice(0, limit)
        .map((key) => ({ key, value: JSON.parse(stored.get(key)!) }));
    },
  };

  const checkSize = (data: unknown) => {
    if (Buffer.byteLength(JSON.stringify(data)) > PUSH_MAX_BYTES) throw new Error("A push cannot exceed 65536 bytes.");
  };

  const ctx = {
    actions: { register: (action: { name: string; executes: Handler }) => actions.set(action.name, action.executes) },
    commands: { register: () => {} },
    ui: { enable: () => {}, disable: () => {} },
    logger: { log: () => {}, debug: () => {}, error: (message: string) => errors.push(message) },
    events: { on: (event: string, handler: EventHandler) => events.set(event, handler) },
    settings: { register: async () => ({ get: () => settings.gmRole }) },
    users: {
      get: async (userId: number) => options.users.find((user) => user.id === userId),
      list: async () => options.users,
    },
    channels: {
      list: async () => [{ id: 1, type: "TEXT" }, ...[...voice.keys(), 99].map((id) => ({ id, type: "VOICE" }))],
    },
    voice: {
      getState: (channelId: number) => {
        const userIds = voice.get(channelId);
        if (!userIds) throw new Error(`no voice runtime for channel ${channelId}`);
        return { users: userIds.map((userId) => ({ userId })), externalStreams: {}, activeSince: null };
      },
    },
    push: {
      toUsers: (userIds: number[], data: CharacterPush) => {
        checkSize(data);
        pushes.push({ to: "users", userIds, data });
      },
      toVoiceChannel: (channelId: number, data: CharacterPush) => {
        checkSize(data);
        pushes.push({ to: "voice", channelId, data });
      },
    },
    storage,
  } as unknown as PluginContext<GameMasterContract>;

  return { ctx, actions, events, stored, pushes, errors, settings, voice };
}
