import type { PluginContext, TInvokerContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";

// The host's limits, from packages/shared/src/plugins/primitives.ts of the
// pinned Sharkord commit; the SDK does not export them.
const PUSH_MAX_BYTES = 65_536;
const STORAGE_KEY_MAX_LENGTH = 256;
const STORAGE_LIST_MAX_LIMIT = 1000;

type Handler = (invoker: TInvokerContext, payload: unknown) => Promise<unknown>;
type EventHandler = (payload: unknown) => void | Promise<void>;
type Push = GameMasterContract["push"];
type Policy = { requiresPermission?: string | null; requiresNativePermission?: string };
type Command = Policy & { name: string; description?: string; args?: { name: string; description?: string }[]; ephemeral?: boolean; executes: Handler };
type Action = Policy & { name: string; executes: Handler };
type PermissionDefinition = { key: string; name: string; description?: string; defaultAccess?: string };
/** A message the plugin sent, as the fake host keeps it. */
export type FakeMessage = { channelId: number; content: string; components: unknown; pinned: boolean; edits: number; parentMessageId?: number };
export type SentPush = { to: "users"; userIds: number[]; data: Push } | { to: "voice"; channelId: number; data: Push };
export type FakeUser = { id: number; roleIds: number[] };

export type FakeOptions = {
  users: FakeUser[];
  gmRole: number;
  /** the admin's language setting; English when left out, as the host's default */
  language?: string;
  /** voice channels with a live runtime and who is connected */
  voice?: Map<number, number[]>;
  /** each storage read and write waits a moment, so concurrent requests interleave */
  slowStorage?: boolean;
  /** direct message conversations between users: hidden from the plugin, and closed to its messages */
  dms?: number[];
  /** channels no user may see or write in */
  hiddenChannels?: number[];
};

const DEFAULT_LIST_LIMIT = 100;
const pause = () => new Promise((resolve) => setTimeout(resolve, 1));

/** A PluginContext that behaves like the host where the character actions depend on it. */
export function fakeContext(options: FakeOptions) {
  const actions = new Map<string, Handler>();
  /** by event, one function that runs every handler registered for it; a handler that fails, fails it, where the host only logs */
  const events = new Map<string, (payload: unknown) => Promise<void>>();
  const stored = new Map<string, string>();
  const pushes: SentPush[] = [];
  const commands = new Map<string, Command>();
  const messageLog = new Map<number, FakeMessage>();
  let lastMessageId = 0;
  const errors: string[] = [];
  /** the settings as an admin saved them; a test may change one between calls */
  const settings: Record<string, unknown> = { gmRole: options.gmRole, language: options.language ?? "en", valueChannels: [] };
  /** each settings.register call's definitions, oldest first */
  const settingRegistrations: unknown[][] = [];
  /** each user's plugin data as a client or the server stored it */
  const userData = new Map<number, Record<string, unknown>>();
  const reads = { userData: 0 };
  const voice = options.voice ?? new Map<number, number[]>();
  const dms = options.dms ?? [];
  const hiddenChannels = options.hiddenChannels ?? [];
  const permissions = new Map<string, PermissionDefinition>();
  /** what each registered command and action asked the host to check, by "command:name" or "action:name" */
  const policies = new Map<string, Policy>();
  /** every registration in the order the plugin made it */
  const registrations: string[] = [];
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

  /** Like the host: a command or an action may only name a permission the plugin has declared. */
  const admit = (kind: "command" | "action", { name, requiresPermission, requiresNativePermission }: Command | Action) => {
    if (requiresPermission != null && !permissions.has(requiresPermission)) {
      throw new Error(`requiresPermission '${requiresPermission}' is not a registered plugin permission.`);
    }
    policies.set(`${kind}:${name}`, { requiresPermission, requiresNativePermission });
    registrations.push(`${kind}:${name}`);
  };
  const declare = (definitions: PermissionDefinition[]) => {
    for (const definition of definitions) {
      if (permissions.has(definition.key)) throw new Error(`Duplicate plugin permission '${definition.key}'.`);
      permissions.set(definition.key, definition);
    }
    registrations.push("permissions");
  };

  const ctx = {
    actions: {
      register: (action: Action) => {
        admit("action", action);
        actions.set(action.name, action.executes);
      },
    },
    commands: {
      register: (command: Command) => {
        admit("command", command);
        commands.set(command.name, command);
      },
    },
    permissions: {
      register: declare,
      userCan: async () => true,
      userCanInChannel: async (_userId: number, channelId: number) => !hiddenChannels.includes(channelId),
    },
    ui: { enable: () => {}, disable: () => {} },
    logger: { log: () => {}, debug: () => {}, error: (message: string) => errors.push(message) },
    events: {
      on: (event: string, handler: EventHandler) => {
        const earlier = events.get(event);
        events.set(event, async (payload) => {
          await Promise.all([earlier?.(payload), handler(payload)]);
        });
      },
    },
    settings: {
      register: async (definitions: unknown[]) => {
        settingRegistrations.push(definitions);
        return { get: (key: string) => settings[key] };
      },
    },
    // As the host: an empty object for a user without data, and a copy, so a caller cannot change what is stored.
    userData: {
      get: async (userId: number) => {
        reads.userData += 1;
        return structuredClone(userData.get(userId) ?? {});
      },
      set: async (userId: number, data: Record<string, unknown>) => {
        userData.set(userId, structuredClone(data));
      },
    },
    users: {
      get: async (userId: number) => options.users.find((user) => user.id === userId),
      list: async () => options.users,
    },
    channels: {
      list: async () => [{ id: 1, type: "TEXT" }, ...[...voice.keys(), 99].map((id) => ({ id, type: "VOICE" }))],
      // ponytail: every id that is not a direct message is a text channel; add a channel list to the options when a test needs a deleted one.
      get: async (channelId: number, { userId }: { userId?: number } = {}) => {
        if (dms.includes(channelId)) return undefined;
        if (userId !== undefined && hiddenChannels.includes(channelId)) return undefined;
        return { id: channelId, type: "TEXT" };
      },
    },
    voice: {
      getState: (channelId: number) => {
        const userIds = voice.get(channelId);
        if (!userIds) throw new Error(`no voice runtime for channel ${channelId}`);
        return { users: userIds.map((userId) => ({ userId })), externalStreams: {}, activeSince: null };
      },
    },
    push: {
      toUsers: (userIds: number[], data: Push) => {
        checkSize(data);
        pushes.push({ to: "users", userIds, data });
      },
      toUser: (userId: number, data: Push) => {
        checkSize(data);
        pushes.push({ to: "users", userIds: [userId], data });
      },
      toVoiceChannel: (channelId: number, data: Push) => {
        checkSize(data);
        pushes.push({ to: "voice", channelId, data });
      },
    },
    messages: {
      send: async (channelId: number, content: string, options: { parentMessageId?: number; components?: unknown } = {}) => {
        if (dms.includes(channelId)) throw new Error("Plugins can only send to their own direct messages.");
        const messageId = ++lastMessageId;
        messageLog.set(messageId, { channelId, content, components: options.components ?? null, pinned: false, edits: 0, parentMessageId: options.parentMessageId });
        return { messageId };
      },
      get: async (messageId: number) => messageLog.get(messageId),
      edit: async (messageId: number, content: string) => {
        const message = messageLog.get(messageId);
        if (!message) throw new Error("Message not found");
        message.content = content;
        message.edits += 1;
      },
      setComponents: async (messageId: number, components: unknown) => {
        const message = messageLog.get(messageId);
        if (!message) throw new Error("Message not found");
        message.components = components;
      },
      pin: async (messageId: number) => {
        const message = messageLog.get(messageId);
        if (!message) throw new Error("Message not found");
        if (message.parentMessageId !== undefined) throw new Error("Cannot pin a thread message");
        message.pinned = true;
      },
      unpin: async (messageId: number) => {
        const message = messageLog.get(messageId);
        if (!message) throw new Error("Message not found");
        message.pinned = false;
      },
      delete: async (messageId: number) => {
        messageLog.delete(messageId);
      },
    },
    storage,
  } as unknown as PluginContext<GameMasterContract>;

  return { ctx, actions, events, stored, pushes, errors, settings, settingRegistrations, userData, reads, voice, commands, messages: messageLog, permissions, policies, registrations };
}

/** What the card of a roll shows: its answer without the id that takes it back. */
export const cardOf = (answer: unknown) => {
  const { rollId: _rollId, ...card } = answer as { rollId?: string };
  return card;
};
