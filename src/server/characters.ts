import { ChannelType, type PluginContext, type TInvokerContext } from "@sharkord/plugin-sdk";
import {
  MAX_CHARACTERS_PER_USER,
  type Character,
  type CharacterPatch,
  type CharacterPush,
  type CharacterView,
  type GameMasterContract,
  type PublicCharacterState,
  type VoiceStateEntry,
} from "../contract";
import { LANGUAGE_NAMES, LANGUAGES, type Texts } from "../texts";
import {
  applyPatch,
  CharacterError,
  checkExpected,
  isCharacterId,
  isPlainObject,
  newCharacter,
  ownerOf,
  publicState,
  readStoredCharacter,
} from "./character-schema";
import { inCallerLanguage, languagesOf } from "./language";
import { canAccessCharacter, gmUserIds, isGm } from "./rights";
import type { WriteQueue } from "./write-queue";

type Context = PluginContext<GameMasterContract>;
type Caller = { userId: number; gm: boolean };
type Entry = { key: string; value: unknown };
type Sentence = (t: Texts) => string;
type VoiceMember = { userId: number; channelId: number };
/** Whether the people in this voice channel may get each other's public values: asked by the snapshot and by every push. */
type ShowsValues = (channelId: number) => boolean;

const PAGE_SIZE = 1000;
const CHARACTER_PREFIX = "char:";
const ACTIVE_PREFIX = "active:";
const VALUE_CHANNELS = "valueChannels";
const characterKey = (characterId: string) => `${CHARACTER_PREFIX}${characterId}`;
const activeKey = (userId: number) => `${ACTIVE_PREFIX}${userId}`;

// A rejection about one payload field: "<field>: <sentence>".
const reject = (field: string, sentence: Sentence): never => {
  throw new CharacterError(field, sentence);
};
// A rejection about no field: a whole sentence the client shows as is.
const refuse = (sentence: Sentence): never => {
  throw new CharacterError("", sentence);
};
// One answer for a foreign and a missing character, so nobody learns which ids exist.
const notFound = () => refuse((t) => t.server.characters.notFound);
const field = (payload: unknown, key: string) => (isPlainObject(payload) ? payload[key] : undefined);
const isDefined = <T>(value: T | undefined): value is T => value !== undefined;

export async function registerCharacters(ctx: Context, queue: WriteQueue) {
  // One call for all settings: a second one replaces the definitions of the first.
  const settings = await ctx.settings.register([
    {
      key: "gmRole",
      name: "Game master role",
      description: "Members of this role see and edit every character. The server owner always can.",
      type: "role",
      defaultValue: 0,
      noneLabel: "Server owner only",
    },
    {
      key: "language",
      name: "Language for chat and commands",
      description:
        "Language of roll, check and initiative messages in the channel and of the command descriptions. " +
        "Command descriptions change after the plugin is switched off and on.",
      type: "enum",
      // English, so an update changes nothing on a server that runs the plugin already.
      defaultValue: "en",
      options: LANGUAGES.map((value) => ({ value, label: LANGUAGE_NAMES[value] })),
    },
    {
      key: VALUE_CHANNELS,
      name: "Voice channels with character values",
      description:
        "Only in these voice channels do the voice cards and the voice list show a character's name, hit points, willpower and conditions. " +
        "With none picked, every voice channel shows them. The character sheet works in every voice channel.",
      type: "channel",
      multiple: true,
      defaultValue: [],
      noneLabel: "All voice channels",
    },
  ] as const);
  const languages = languagesOf(ctx, () => settings.get("language"));
  // A deleted channel stays in the list and matches nothing: the host never gives its id away again.
  const showsValues = (channelId: number) => {
    const chosen = settings.get(VALUE_CHANNELS);
    return chosen.length === 0 || chosen.includes(channelId);
  };
  const characters = new CharacterActions(ctx, queue, () => settings.get("gmRole"), showsValues);

  const forCaller = <R>(executes: (invoker: TInvokerContext, payload: unknown) => Promise<R>) => inCallerLanguage(languages, executes);
  ctx.actions.register({ name: "char.create", executes: forCaller(characters.create) });
  ctx.actions.register({ name: "char.get", executes: forCaller(characters.get) });
  ctx.actions.register({ name: "char.listMine", executes: forCaller(characters.listMine) });
  ctx.actions.register({ name: "char.listParty", executes: forCaller(characters.listParty) });
  ctx.actions.register({ name: "char.update", executes: forCaller(characters.update) });
  ctx.actions.register({ name: "char.delete", executes: forCaller(characters.remove) });
  ctx.actions.register({ name: "char.setActive", executes: forCaller(characters.setActive) });
  ctx.actions.register({ name: "char.voiceState", executes: forCaller(characters.voiceState) });
  ctx.events.on("user:joined_voice", characters.onJoinedVoice);
  ctx.events.on("user:left_voice", characters.onLeftVoice);
  ctx.events.on("setting:set", async ({ key }) => {
    if (key === VALUE_CHANNELS) await characters.refreshVoice();
  });
  return {
    gmRoleId: () => settings.get("gmRole"),
    changeCharacter: characters.change,
    /** `listener` hears of each user whose active character was switched or deleted */
    onActiveChanged: (listener: (userId: number) => void) => void (characters.activeChanged = listener),
    languages,
  };
}

/** What registerCharacters hands to the other parts of the server. */
export type Characters = Awaited<ReturnType<typeof registerCharacters>>;

/** The character actions; each checks the caller's rights itself. Methods are arrow fields so they can be registered as is. */
class CharacterActions {
  private readonly store: CharacterStore;
  private readonly announce: Announcer;
  activeChanged = (_userId: number) => {};

  constructor(
    private readonly ctx: Context,
    private readonly queue: WriteQueue,
    private readonly gmRoleId: () => number,
    private readonly showsValues: ShowsValues,
  ) {
    this.store = new CharacterStore(ctx);
    this.announce = new Announcer(ctx, gmRoleId, showsValues);
  }

  create = async (invoker: TInvokerContext, payload: unknown): Promise<CharacterView> => {
    const me = await this.caller(invoker);
    return this.queue.run(me.userId, async () => {
      const existing = await this.ctx.storage.list({ prefix: `${CHARACTER_PREFIX}${me.userId}:`, limit: MAX_CHARACTERS_PER_USER + 1 });
      if (existing.length >= MAX_CHARACTERS_PER_USER) {
        refuse((t) => t.server.characters.limit(MAX_CHARACTERS_PER_USER));
      }
      const character = applyPatch(newCharacter(`${me.userId}:${crypto.randomUUID()}`, me.userId), payload);
      await this.ctx.storage.set(characterKey(character.id), character);
      // A first character becomes active by itself: there is nothing to choose.
      const active = existing.length === 0;
      if (active) await this.ctx.storage.set(activeKey(me.userId), character.id);
      await this.announce.saved(character, active, active);
      return { ...character, active };
    });
  };

  get = async (invoker: TInvokerContext, payload: unknown): Promise<CharacterView> => {
    return this.view(await this.loadFor(await this.caller(invoker), field(payload, "characterId")));
  };

  listMine = async (invoker: TInvokerContext): Promise<CharacterView[]> => {
    const me = await this.caller(invoker);
    const [entries, activeId] = await Promise.all([
      this.store.listAll(`${CHARACTER_PREFIX}${me.userId}:`),
      this.store.activeIdOf(me.userId),
    ]);
    return this.store.readAll(entries).map((character) => ({ ...character, active: character.id === activeId }));
  };

  listParty = async (invoker: TInvokerContext, payload: unknown): Promise<CharacterView[]> => {
    const me = await this.caller(invoker);
    if (!me.gm) refuse((t) => t.server.characters.partyGmOnly);
    const voiceOnly = field(payload, "voiceOnly");
    if (typeof voiceOnly !== "boolean") return reject("voiceOnly", (t) => t.server.fields.trueOrFalse);
    if (voiceOnly) return this.partyInVoice(invoker.currentVoiceChannelId);
    const [entries, pointers] = await Promise.all([this.store.listAll(CHARACTER_PREFIX), this.store.listAll(ACTIVE_PREFIX)]);
    const activeIds = activeIdsOf(pointers);
    return this.store.readAll(entries).map((character) => ({ ...character, active: activeIds.has(character.id) }));
  };

  update = async (invoker: TInvokerContext, payload: unknown): Promise<CharacterView> => {
    const me = await this.caller(invoker);
    const characterId = this.checkAccess(me, field(payload, "characterId"));
    return this.queue.run(ownerOf(characterId), async () => {
      const stored = await this.loadFor(me, characterId);
      const expected = field(payload, "expected");
      if (expected !== undefined) checkExpected(stored, expected);
      const character = applyPatch(stored, field(payload, "patch"));
      await this.ctx.storage.set(characterKey(character.id), character);
      const updated = await this.view(character);
      await this.announce.saved(character, updated.active, false);
      return updated;
    });
  };

  remove = async (invoker: TInvokerContext, payload: unknown): Promise<void> => {
    const me = await this.caller(invoker);
    const characterId = this.checkAccess(me, field(payload, "characterId"));
    const owner = ownerOf(characterId);
    await this.queue.run(owner, async () => {
      // Raw read: a game master can delete a record that no longer validates.
      if ((await this.ctx.storage.get(characterKey(characterId))) === undefined) notFound();
      await this.ctx.storage.delete(characterKey(characterId));
      // The owner's pointer, not the caller's: a game master may be deleting.
      const wasActive = (await this.store.activeIdOf(owner)) === characterId;
      if (wasActive) {
        await this.ctx.storage.delete(activeKey(owner));
        this.activeChanged(owner);
      }
      await this.announce.deleted(owner, characterId, wasActive);
    });
  };

  setActive = async (invoker: TInvokerContext, payload: unknown): Promise<void> => {
    const me = await this.caller(invoker);
    const characterId = field(payload, "characterId");
    await this.queue.run(me.userId, async () => {
      if (characterId === null) {
        await this.ctx.storage.delete(activeKey(me.userId));
        this.activeChanged(me.userId);
        return this.announce.activeChanged(me.userId, null);
      }
      // Only one's own character, a game master's included.
      const character = await this.loadFor({ userId: me.userId, gm: false }, characterId);
      await this.ctx.storage.set(activeKey(me.userId), character.id);
      this.activeChanged(me.userId);
      await this.announce.activeChanged(me.userId, character);
    });
  };

  /**
   * A change the server makes itself, saved and announced like char.update. It checks no rights:
   * callers pass only a character of the caller, for a push the one that rolled, which may no
   * longer be active. `change` gets the stored record inside
   * the owner's queue, once, and must be synchronous and change nothing itself, since a storage read or an action from it
   * would wait for the queue it runs in for ever; it may roll dice. What `change` or the validation throws goes to
   * the caller and nothing is saved. Resolves to the saved record, or undefined when nothing was
   * saved: the record is missing, or `change` returned undefined.
   */
  change = (characterId: string, change: (stored: Character) => CharacterPatch | undefined): Promise<Character | undefined> =>
    this.queue.run(ownerOf(characterId), async () => {
      const stored = await this.store.load(characterId);
      const patch = stored && change(stored);
      if (!stored || !patch) return undefined;
      const character = applyPatch(stored, patch);
      await this.ctx.storage.set(characterKey(character.id), character);
      await this.announce.saved(character, (await this.view(character)).active, false);
      return character;
    });

  voiceState = async (invoker: TInvokerContext, payload: unknown): Promise<VoiceStateEntry[]> => {
    await this.caller(invoker);
    const channelId = field(payload, "channelId");
    if (!Number.isInteger(channelId)) return reject("channelId", (t) => t.server.fields.wholeNumber);
    if (!isInVoice(this.ctx, channelId as number, invoker.userId)) refuse((t) => t.server.characters.notInVoice);
    const states = await Promise.all(
      voiceUserIds(this.ctx, channelId as number).map(async (userId) => {
        const character = await this.store.activeCharacterOf(userId);
        return character && { userId, state: publicState(character) };
      }),
    );
    // Asked after the reads, so a setting saved meanwhile counts.
    return this.showsValues(channelId as number) ? states.filter(isDefined) : [];
  };

  /**
   * Those who stayed in the channel may still hold the joiner's values from an earlier visit, so a join always
   * says something. The joiner gets everyone else's: a client asks for the snapshot before the host has
   * finished its join, and not again after a reconnect, which joins anew.
   */
  onJoinedVoice = async ({ userId, channelId }: VoiceMember): Promise<void> => {
    await Promise.all([this.tellVoice({ userId, channelId }), this.tellJoiner(userId, channelId)]);
  };

  /** Takes the values off those who stay, so nothing old shows for a moment when the user comes back. */
  onLeftVoice = ({ userId, channelId }: VoiceMember): Promise<void> =>
    this.queue.run(userId, () => this.announce.voiceStateOrClear(channelId, userId, null));

  /** Brings everyone in voice in line with a changed choice of channels. */
  refreshVoice = async (): Promise<void> => {
    const channels = await voiceChannels(this.ctx);
    const members = channels.flatMap(({ id }) => voiceUserIds(this.ctx, id).map((userId) => ({ channelId: id, userId })));
    await Promise.all(members.map(this.tellVoice));
  };

  // In the user's queue, so a change saved meanwhile is not overwritten by the values read before it.
  private tellVoice = ({ userId, channelId }: VoiceMember): Promise<void> =>
    this.queue.run(userId, async () => {
      const character = await this.store.activeCharacterOf(userId);
      await this.announce.voiceStateOrClear(channelId, userId, character ? publicState(character) : null);
    });

  // Whoever has an active character but is not in the channel is cleared: they may have left while the joiner was away.
  private async tellJoiner(joinerId: number, channelId: number): Promise<void> {
    const pointers = await this.store.listAll(ACTIVE_PREFIX);
    const players = pointers.map(({ key }) => Number(key.slice(ACTIVE_PREFIX.length)));
    const others = new Set([...players, ...voiceUserIds(this.ctx, channelId)]);
    others.delete(joinerId);
    await Promise.all([...others].map((userId) => this.tellJoinerAbout(userId, joinerId, channelId)));
  }

  // In the queue of the user it is about, as tellVoice, and who is in the channel is asked after the read.
  private tellJoinerAbout = (userId: number, joinerId: number, channelId: number): Promise<void> =>
    this.queue.run(userId, async () => {
      const character = await this.store.activeCharacterOf(userId);
      if (!isInVoice(this.ctx, channelId, joinerId)) return;
      const state = character && isInVoice(this.ctx, channelId, userId) ? publicState(character) : null;
      await this.announce.voiceStateToJoiner(joinerId, channelId, userId, state);
    });

  private async caller(invoker: TInvokerContext): Promise<Caller> {
    const user = await this.ctx.users.get(invoker.userId);
    if (!user) return refuse((t) => t.server.characters.unknownAccount);
    return { userId: user.id, gm: isGm(user.roleIds, this.gmRoleId()) };
  }

  // The stored owner always equals the id's prefix (readStoredCharacter checks
  // it), so the rights check needs no read and cannot leak whether an id exists.
  private checkAccess(me: Caller, characterId: unknown): string {
    if (!isCharacterId(characterId) || !canAccessCharacter(ownerOf(characterId), me.userId, me.gm)) {
      return notFound();
    }
    return characterId;
  }

  private async loadFor(me: Caller, characterId: unknown): Promise<Character> {
    return (await this.store.load(this.checkAccess(me, characterId))) ?? notFound();
  }

  private async view(character: Character): Promise<CharacterView> {
    return { ...character, active: (await this.store.activeIdOf(character.ownerUserId)) === character.id };
  }

  private async partyInVoice(channelId: number | undefined): Promise<CharacterView[]> {
    if (channelId === undefined) return [];
    const characters = await Promise.all(voiceUserIds(this.ctx, channelId).map(this.store.activeCharacterOf));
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

const voiceChannels = async (ctx: Context) => (await ctx.channels.list()).filter(({ type }) => type === ChannelType.VOICE);

/** Everyone connected to the channel; nobody when it has no voice runtime, where the host throws. */
export function voiceUserIds(ctx: Context, channelId: number): number[] {
  try {
    return ctx.voice.getState(channelId).users.map((user) => user.userId);
  } catch {
    return [];
  }
}

/**
 * Whether the user is connected to the channel. Asked of the host, not read from the caller's
 * currentVoiceChannelId, which stays set when the server takes someone out of voice.
 */
export const isInVoice = (ctx: Context, channelId: number, userId: number) => voiceUserIds(ctx, channelId).includes(userId);

export class CharacterStore {
  constructor(private readonly ctx: Context) {}

  async load(characterId: string): Promise<Character | undefined> {
    const value = await this.ctx.storage.get(characterKey(characterId));
    return value === undefined ? undefined : readStoredCharacter(value, characterId);
  }

  async activeIdOf(userId: number): Promise<string | undefined> {
    const pointer = await this.ctx.storage.get(activeKey(userId));
    return typeof pointer === "string" ? pointer : undefined;
  }

  /** A pointer to a missing, broken or foreign character counts as no active character. */
  activeCharacterOf = async (userId: number): Promise<Character | undefined> => {
    const pointer = await this.activeIdOf(userId);
    if (!isCharacterId(pointer) || ownerOf(pointer) !== userId) return undefined;
    return this.load(pointer).catch(() => undefined);
  };

  /** Every entry under `prefix`, page by page: one list call returns at most PAGE_SIZE. */
  async listAll(prefix: string): Promise<Entry[]> {
    const entries: Entry[] = [];
    let after: string | undefined;
    while (true) {
      const page = await this.ctx.storage.list({ prefix, limit: PAGE_SIZE, after });
      entries.push(...page);
      if (page.length < PAGE_SIZE) return entries;
      after = page.at(-1)!.key;
    }
  }

  /** One broken record must not hide the rest, so it is logged and skipped. */
  readAll(entries: Entry[]): Character[] {
    return entries.flatMap(({ key, value }) => {
      try {
        return [readStoredCharacter(value, key.slice(CHARACTER_PREFIX.length))];
      } catch (error) {
        this.ctx.logger.error(`Skipped character ${key}: ${(error as Error).message}`);
        return [];
      }
    });
  }
}

/**
 * Pushes after a saved change, one character per push: full records to the
 * owner and the game masters, public values to the owner's voice channel if it shows them. A
 * failed push is logged and leaves the saved change in place.
 */
class Announcer {
  constructor(
    private readonly ctx: Context,
    private readonly gmRoleId: () => number,
    private readonly showsValues: ShowsValues,
  ) {}

  saved(character: Character, active: boolean, becameActive: boolean) {
    const owner = character.ownerUserId;
    return this.safely(async () => {
      await this.toOwnerAndGms(owner, { type: "character", character, active });
      if (becameActive) await this.toOwnerAndGms(owner, { type: "activeCharacter", userId: owner, characterId: character.id });
      if (active) await this.toOwnersVoiceChannel(owner, publicState(character));
    });
  }

  deleted(ownerUserId: number, characterId: string, wasActive: boolean) {
    return this.safely(async () => {
      await this.toOwnerAndGms(ownerUserId, { type: "characterDeleted", characterId });
      if (!wasActive) return;
      await this.toOwnerAndGms(ownerUserId, { type: "activeCharacter", userId: ownerUserId, characterId: null });
      await this.toOwnersVoiceChannel(ownerUserId, null);
    });
  }

  activeChanged(userId: number, character: Character | null) {
    return this.safely(async () => {
      await this.toOwnerAndGms(userId, { type: "activeCharacter", userId, characterId: character?.id ?? null });
      await this.toOwnersVoiceChannel(userId, character && publicState(character));
    });
  }

  /** Unlike the other pushes this one reaches a channel that shows no values, to take away what it showed before. */
  voiceStateOrClear(channelId: number, userId: number, state: PublicCharacterState | null) {
    return this.safely(async () =>
      this.ctx.push.toVoiceChannel(channelId, { type: "voiceState", userId, state: this.showsValues(channelId) ? state : null }),
    );
  }

  /** voiceStateOrClear for one member of the channel, who has just joined it. */
  voiceStateToJoiner(joinerId: number, channelId: number, userId: number, state: PublicCharacterState | null) {
    return this.safely(async () =>
      this.ctx.push.toUser(joinerId, { type: "voiceState", userId, state: this.showsValues(channelId) ? state : null }),
    );
  }

  private async toOwnerAndGms(ownerUserId: number, data: CharacterPush) {
    const gms = gmUserIds(await this.ctx.users.list(), this.gmRoleId());
    this.ctx.push.toUsers([...new Set([ownerUserId, ...gms])], data);
  }

  private async toOwnersVoiceChannel(userId: number, state: PublicCharacterState | null) {
    const channel = (await voiceChannels(this.ctx)).find(({ id }) => isInVoice(this.ctx, id, userId));
    if (channel && this.showsValues(channel.id)) this.ctx.push.toVoiceChannel(channel.id, { type: "voiceState", userId, state });
  }

  private async safely(work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      this.ctx.logger.error(`Push failed, the change is saved: ${(error as Error).message}`);
    }
  }
}
