import { ChannelType, type PluginContext, type TInvokerContext } from "@sharkord/plugin-sdk";
import {
  ERROR_PREFIX,
  MAX_CHARACTERS_PER_USER,
  type Character,
  type CharacterPush,
  type CharacterView,
  type GameMasterContract,
  type PublicCharacterState,
  type VoiceStateEntry,
} from "../contract";
import {
  applyPatch,
  CharacterError,
  isCharacterId,
  isPlainObject,
  newCharacter,
  ownerOf,
  publicState,
  readStoredCharacter,
} from "./character-schema";
import { canAccessCharacter, gmUserIds, isGm } from "./rights";
import type { WriteQueue } from "./write-queue";

type Context = PluginContext<GameMasterContract>;
type Caller = { userId: number; gm: boolean };
type Entry = { key: string; value: unknown };

const PAGE_SIZE = 1000;
const CHARACTER_PREFIX = "char:";
const ACTIVE_PREFIX = "active:";
const characterKey = (characterId: string) => `${CHARACTER_PREFIX}${characterId}`;
const activeKey = (userId: number) => `${ACTIVE_PREFIX}${userId}`;

const reject = (prefix: string, message: string): never => {
  throw new CharacterError(`${prefix}: ${message}`);
};
// One answer for a foreign and a missing character, so nobody learns which ids exist.
const notFound = () => reject(ERROR_PREFIX.notFound, "no such character; reload the list");
const field = (payload: unknown, key: string) => (isPlainObject(payload) ? payload[key] : undefined);
const isDefined = <T>(value: T | undefined): value is T => value !== undefined;

export async function registerCharacters(ctx: Context, queue: WriteQueue) {
  const settings = await ctx.settings.register([
    {
      key: "gmRole",
      name: "Game master role",
      description: "Members of this role see and edit every character. The server owner always can.",
      type: "role",
      defaultValue: 0,
      noneLabel: "Server owner only",
    },
  ] as const);
  const characters = characterService(ctx, queue, () => settings.get("gmRole"));

  ctx.actions.register({ name: "char.create", executes: characters.create });
  ctx.actions.register({ name: "char.get", executes: characters.get });
  ctx.actions.register({ name: "char.listMine", executes: characters.listMine });
  ctx.actions.register({ name: "char.listParty", executes: characters.listParty });
  ctx.actions.register({ name: "char.update", executes: characters.update });
  ctx.actions.register({ name: "char.delete", executes: characters.remove });
  ctx.actions.register({ name: "char.setActive", executes: characters.setActive });
  ctx.actions.register({ name: "char.voiceState", executes: characters.voiceState });
  ctx.events.on("user:joined_voice", characters.onJoinedVoice);
}

function characterService(ctx: Context, queue: WriteQueue, gmRoleId: () => number) {
  const store = characterStore(ctx);
  const announce = announcer(ctx, gmRoleId);

  async function caller(invoker: TInvokerContext): Promise<Caller> {
    const user = await ctx.users.get(invoker.userId);
    if (!user) return reject(ERROR_PREFIX.access, "unknown user; sign in again");
    return { userId: user.id, gm: isGm(user.roleIds, gmRoleId()) };
  }

  // The stored owner always equals the id's prefix (readStoredCharacter checks
  // it), so the rights check needs no read and cannot leak whether an id exists.
  function checkAccess(me: Caller, characterId: unknown): string {
    if (!isCharacterId(characterId) || !canAccessCharacter(ownerOf(characterId), me.userId, me.gm)) {
      return notFound();
    }
    return characterId;
  }

  async function loadFor(me: Caller, characterId: unknown): Promise<Character> {
    return (await store.load(checkAccess(me, characterId))) ?? notFound();
  }

  async function view(character: Character): Promise<CharacterView> {
    return { ...character, active: (await store.activeIdOf(character.ownerUserId)) === character.id };
  }

  return {
    async create(invoker: TInvokerContext, payload: unknown): Promise<CharacterView> {
      const me = await caller(invoker);
      return queue.run(me.userId, async () => {
        const existing = await ctx.storage.list({ prefix: `${CHARACTER_PREFIX}${me.userId}:`, limit: MAX_CHARACTERS_PER_USER + 1 });
        if (existing.length >= MAX_CHARACTERS_PER_USER) {
          reject(ERROR_PREFIX.limit, `you already have ${MAX_CHARACTERS_PER_USER} characters; delete one first`);
        }
        const character = applyPatch(newCharacter(`${me.userId}:${crypto.randomUUID()}`, me.userId), payload);
        await ctx.storage.set(characterKey(character.id), character);
        // A first character becomes active by itself: there is nothing to choose.
        const active = existing.length === 0;
        if (active) await ctx.storage.set(activeKey(me.userId), character.id);
        await announce.saved(character, active, active);
        return { ...character, active };
      });
    },

    async get(invoker: TInvokerContext, payload: unknown): Promise<CharacterView> {
      return view(await loadFor(await caller(invoker), field(payload, "characterId")));
    },

    async listMine(invoker: TInvokerContext): Promise<CharacterView[]> {
      const me = await caller(invoker);
      const [entries, activeId] = await Promise.all([
        store.listAll(`${CHARACTER_PREFIX}${me.userId}:`),
        store.activeIdOf(me.userId),
      ]);
      return store.readAll(entries).map((character) => ({ ...character, active: character.id === activeId }));
    },

    async listParty(invoker: TInvokerContext, payload: unknown): Promise<CharacterView[]> {
      const me = await caller(invoker);
      if (!me.gm) reject(ERROR_PREFIX.access, "only the game master sees the whole party");
      const voiceOnly = field(payload, "voiceOnly");
      if (typeof voiceOnly !== "boolean") return reject("voiceOnly", "must be true or false");
      if (voiceOnly) return partyInVoice(invoker.currentVoiceChannelId);
      const [entries, pointers] = await Promise.all([store.listAll(CHARACTER_PREFIX), store.listAll(ACTIVE_PREFIX)]);
      const activeIds = activeIdsOf(pointers);
      return store.readAll(entries).map((character) => ({ ...character, active: activeIds.has(character.id) }));
    },

    async update(invoker: TInvokerContext, payload: unknown): Promise<CharacterView> {
      const me = await caller(invoker);
      const characterId = checkAccess(me, field(payload, "characterId"));
      return queue.run(ownerOf(characterId), async () => {
        const character = applyPatch(await loadFor(me, characterId), field(payload, "patch"));
        await ctx.storage.set(characterKey(character.id), character);
        const updated = await view(character);
        await announce.saved(character, updated.active, false);
        return updated;
      });
    },

    async remove(invoker: TInvokerContext, payload: unknown): Promise<void> {
      const me = await caller(invoker);
      const characterId = checkAccess(me, field(payload, "characterId"));
      const owner = ownerOf(characterId);
      await queue.run(owner, async () => {
        // Raw read: a game master can delete a record that no longer validates.
        if ((await ctx.storage.get(characterKey(characterId))) === undefined) notFound();
        await ctx.storage.delete(characterKey(characterId));
        // The owner's pointer, not the caller's: a game master may be deleting.
        const wasActive = (await store.activeIdOf(owner)) === characterId;
        if (wasActive) await ctx.storage.delete(activeKey(owner));
        await announce.deleted(owner, characterId, wasActive);
      });
    },

    async setActive(invoker: TInvokerContext, payload: unknown): Promise<void> {
      const me = await caller(invoker);
      const characterId = field(payload, "characterId");
      await queue.run(me.userId, async () => {
        if (characterId === null) {
          await ctx.storage.delete(activeKey(me.userId));
          return announce.activeChanged(me.userId, null);
        }
        // Only one's own character, a game master's included.
        const character = await loadFor({ userId: me.userId, gm: false }, characterId);
        await ctx.storage.set(activeKey(me.userId), character.id);
        await announce.activeChanged(me.userId, character);
      });
    },

    async voiceState(invoker: TInvokerContext, payload: unknown): Promise<VoiceStateEntry[]> {
      await caller(invoker);
      const channelId = field(payload, "channelId");
      if (!Number.isInteger(channelId)) return reject("channelId", "must be a whole number");
      if (channelId !== invoker.currentVoiceChannelId) {
        reject(ERROR_PREFIX.access, "you are not connected to this voice channel");
      }
      const states = await Promise.all(
        voiceUserIds(ctx, channelId as number).map(async (userId) => {
          const character = await store.activeCharacterOf(userId);
          return character && { userId, state: publicState(character) };
        }),
      );
      return states.filter(isDefined);
    },

    async onJoinedVoice({ userId, channelId }: { userId: number; channelId: number }): Promise<void> {
      const character = await store.activeCharacterOf(userId);
      if (character) await announce.voiceState(channelId, userId, publicState(character));
    },
  };

  async function partyInVoice(channelId: number | undefined): Promise<CharacterView[]> {
    if (channelId === undefined) return [];
    const characters = await Promise.all(voiceUserIds(ctx, channelId).map(store.activeCharacterOf));
    return characters.filter(isDefined).map((character) => ({ ...character, active: true }));
  }
}

/** Ids of the characters that `active:<userId>` pointers name, ignoring pointers to someone else's. */
function activeIdsOf(pointers: Entry[]): Set<string> {
  const ids = pointers
    .filter(({ key, value }) => isCharacterId(value) && ownerOf(value) === Number(key.slice(ACTIVE_PREFIX.length)))
    .map(({ value }) => value as string);
  return new Set(ids);
}

/** Everyone connected to the channel; nobody when it has no voice runtime, where the host throws. */
function voiceUserIds(ctx: Context, channelId: number): number[] {
  try {
    return ctx.voice.getState(channelId).users.map((user) => user.userId);
  } catch {
    return [];
  }
}

function characterStore(ctx: Context) {
  async function load(characterId: string): Promise<Character | undefined> {
    const value = await ctx.storage.get(characterKey(characterId));
    return value === undefined ? undefined : readStoredCharacter(value, characterId);
  }

  async function activeIdOf(userId: number): Promise<string | undefined> {
    const pointer = await ctx.storage.get(activeKey(userId));
    return typeof pointer === "string" ? pointer : undefined;
  }

  return {
    load,
    activeIdOf,

    /** A pointer to a missing, broken or foreign character counts as no active character. */
    async activeCharacterOf(userId: number): Promise<Character | undefined> {
      const pointer = await activeIdOf(userId);
      if (!isCharacterId(pointer) || ownerOf(pointer) !== userId) return undefined;
      return load(pointer).catch(() => undefined);
    },

    /** Every entry under `prefix`, page by page: one list call returns at most PAGE_SIZE. */
    async listAll(prefix: string): Promise<Entry[]> {
      const entries: Entry[] = [];
      let after: string | undefined;
      while (true) {
        const page = await ctx.storage.list({ prefix, limit: PAGE_SIZE, after });
        entries.push(...page);
        if (page.length < PAGE_SIZE) return entries;
        after = page.at(-1)!.key;
      }
    },

    /** One broken record must not hide the rest, so it is logged and skipped. */
    readAll(entries: Entry[]): Character[] {
      return entries.flatMap(({ key, value }) => {
        try {
          return [readStoredCharacter(value, key.slice(CHARACTER_PREFIX.length))];
        } catch (error) {
          ctx.logger.error(`Skipped character ${key}: ${(error as Error).message}`);
          return [];
        }
      });
    },
  };
}

/**
 * Pushes after a saved change, one character per push: full records to the
 * owner and the game masters, public values to the owner's voice channel. A
 * failed push is logged and leaves the saved change in place.
 */
function announcer(ctx: Context, gmRoleId: () => number) {
  async function toOwnerAndGms(ownerUserId: number, data: CharacterPush) {
    const gms = gmUserIds(await ctx.users.list(), gmRoleId());
    ctx.push.toUsers([...new Set([ownerUserId, ...gms])], data);
  }

  async function toOwnersVoiceChannel(userId: number, state: PublicCharacterState | null) {
    const channels = await ctx.channels.list();
    const channel = channels.find(
      ({ id, type }) => type === ChannelType.VOICE && voiceUserIds(ctx, id).includes(userId),
    );
    if (channel) voiceState(channel.id, userId, state);
  }

  function voiceState(channelId: number, userId: number, state: PublicCharacterState | null) {
    ctx.push.toVoiceChannel(channelId, { type: "voiceState", userId, state });
  }

  async function safely(work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      ctx.logger.error(`Push failed, the change is saved: ${(error as Error).message}`);
    }
  }

  return {
    saved: (character: Character, active: boolean, becameActive: boolean) =>
      safely(async () => {
        await toOwnerAndGms(character.ownerUserId, { type: "character", character, active });
        if (becameActive) {
          await toOwnerAndGms(character.ownerUserId, { type: "activeCharacter", userId: character.ownerUserId, characterId: character.id });
        }
        if (active) await toOwnersVoiceChannel(character.ownerUserId, publicState(character));
      }),

    deleted: (ownerUserId: number, characterId: string, wasActive: boolean) =>
      safely(async () => {
        await toOwnerAndGms(ownerUserId, { type: "characterDeleted", characterId });
        if (!wasActive) return;
        await toOwnerAndGms(ownerUserId, { type: "activeCharacter", userId: ownerUserId, characterId: null });
        await toOwnersVoiceChannel(ownerUserId, null);
      }),

    activeChanged: (userId: number, character: Character | null) =>
      safely(async () => {
        await toOwnerAndGms(userId, { type: "activeCharacter", userId, characterId: character?.id ?? null });
        await toOwnersVoiceChannel(userId, character && publicState(character));
      }),

    voiceState: (channelId: number, userId: number, state: PublicCharacterState) =>
      safely(async () => voiceState(channelId, userId, state)),
  };
}
