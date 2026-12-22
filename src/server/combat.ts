import type { PluginContext, TCommandArg, TInvokerContext, TPluginMessageComponent } from "@sharkord/plugin-sdk";
import { randomInt } from "node:crypto";
import { INITIATIVE_COMPONENT, type CombatArgs, type GameMasterContract, type InitiativeProps } from "../contract";
import { TextError, TEXTS, type Language, type Texts } from "../texts";
import {
  addParticipant,
  CombatError,
  MAX_NAME_LENGTH,
  nextTurn,
  startCombat,
  swapCards,
  type Combat,
  type Entry,
  type RandomBelow,
} from "./combat-core";
import { CharacterStore, isInVoice, voiceUserIds, type Characters } from "./characters";
import { answerInCallerLanguage, inCallerLanguage, type Answer, type Languages } from "./language";
import { COMBAT_PERMISSION, isGm } from "./rights";
import { createWriteQueue, type WriteQueue } from "./write-queue";

type Context = PluginContext<GameMasterContract>;
type StoredCombat = Combat & {
  messageId: number;
  /** where the players sat at the start; missing on a combat from before it was stored, which only its tracker shows */
  voiceChannelId?: number;
  /** when it last changed, in ms, different for every change */
  updatedAt?: number;
};
type Subcommand = "start" | "add" | "next" | "swap" | "end";

const STORAGE_PREFIX = "combat:";
const combatKey = (channelId: number) => `${STORAGE_PREFIX}${channelId}`;

// The host splits a command at spaces and silently drops tokens beyond the
// declared args, so a fourth slot is declared only to notice that more was typed.
const combatArgs = (t: Texts["server"]["commands"]): TCommandArg[] => [
  { name: "sub", type: "string", required: true, description: t.sub },
  { name: "who", type: "string", description: t.who },
  { name: "with", type: "string", description: t.with },
  { name: "extra", type: "string", description: t.combatExtra },
];

/** How many of `who` and `with` each subcommand takes. */
const ARGUMENT_COUNT: Record<Subcommand, number> = { start: 0, add: 1, next: 0, swap: 2, end: 0 };

const fail = (code: string, sentence: (t: Texts) => string): never => {
  throw new CombatError(code, sentence);
};

export function registerCombat(
  ctx: Context,
  queue: WriteQueue,
  { gmRoleId, languages }: Pick<Characters, "gmRoleId" | "languages">,
  randomBelow: RandomBelow = randomInt,
) {
  const combat = new CombatCommand(ctx, queue, gmRoleId, languages, randomBelow);
  // Read once, as for the roll commands.
  const t = TEXTS[languages.server()].server.commands;
  ctx.commands.register({
    name: "combat",
    description: t.combat,
    args: combatArgs(t),
    // Errors, help and the short answers reach only the game master; the tracker is a plugin message.
    ephemeral: true,
    requiresPermission: COMBAT_PERMISSION,
    executes: answerInCallerLanguage(languages, combat.execute),
  });
  ctx.actions.register({
    name: "combat.state",
    description: "The combat that runs in the caller's voice channel, or null.",
    executes: inCallerLanguage(languages, combat.state),
  });
  // A client asks for the state before the host has finished its join, and not again after a
  // reconnect, which joins anew. So a join is answered with a push, null included: the combat
  // the client still shows may have ended while it was away.
  ctx.events.on("user:joined_voice", ({ channelId }) => combat.announceCombat(channelId));
}

class CombatCommand {
  private readonly characters: CharacterStore;
  /** By voice channel, and apart from `queue`, whose task waits for the push. */
  private readonly pushes = createWriteQueue();
  private lastChange = 0;

  constructor(
    private readonly ctx: Context,
    private readonly queue: WriteQueue,
    private readonly gmRoleId: () => number,
    private readonly languages: Languages,
    private readonly randomBelow: RandomBelow,
  ) {
    this.characters = new CharacterStore(ctx);
  }

  execute = async (invoker: TInvokerContext, args: CombatArgs): Promise<Answer> => {
    // The rights check comes first, so nobody else learns anything about a combat.
    const user = await this.ctx.users.get(invoker.userId);
    if (!user || !isGm(user.roleIds, this.gmRoleId())) fail("COMBAT_NOT_GM", (t) => t.server.combat.notGm);
    const sub = this.readSubcommand(args);
    if (invoker.channelId === undefined) fail("COMBAT_NO_CHANNEL", (t) => t.server.combat.noChannel);
    const channelId = invoker.channelId!;
    // The host hides direct messages from a plugin and refuses its messages there, so the tracker could not be posted.
    if (!(await this.ctx.channels.get(channelId))) fail("COMBAT_IN_DM", (t) => t.server.combat.inDm);
    return this.queue.run(channelId, () => this[sub](channelId, invoker, args));
  };

  state = async (invoker: TInvokerContext, payload: unknown): Promise<InitiativeProps | null> => {
    const { channelId } = (payload ?? {}) as { channelId?: unknown };
    if (!Number.isInteger(channelId)) throw new TextError("channelId", (t) => t.server.fields.wholeNumber);
    if (!isInVoice(this.ctx, channelId as number, invoker.userId)) throw new TextError("", (t) => t.server.characters.notInVoice);
    return this.combatIn(channelId as number);
  };

  private readSubcommand({ sub, who, with: second, extra }: CombatArgs): Subcommand {
    if (!sub || !Object.hasOwn(ARGUMENT_COUNT, sub)) return fail("COMBAT_BAD_SUBCOMMAND", (t) => t.server.combat.badSubcommand(t.server.combat.help));
    const given = [who, second].filter((word) => word !== undefined).length;
    if (sub === "start" && (given > 0 || extra !== undefined)) {
      fail("COMBAT_START_TAKES_NO_NAMES", (t) => t.server.combat.startTakesNoNames);
    }
    if (extra !== undefined || given > ARGUMENT_COUNT[sub as Subcommand]) {
      fail("COMBAT_TOO_MANY_WORDS", (t) => t.server.combat.tooManyWords(sub, t.server.combat.help));
    }
    return sub as Subcommand;
  }

  private async start(channelId: number, invoker: TInvokerContext): Promise<Answer> {
    if (invoker.parentMessageId !== undefined) {
      fail("COMBAT_IN_THREAD", (t) => t.server.combat.inThread);
    }
    if (await this.load(channelId)) fail("COMBAT_RUNNING", (t) => t.server.combat.running);
    const combat = startCombat(await this.voiceEntries(invoker), this.randomBelow);
    const messageId = await this.postTracker(channelId, combat);
    await this.store(channelId, combat, messageId, invoker.currentVoiceChannelId);
    this.announceTurn(channelId, combat);
    return (language) => answersIn(language).combatStarted(turnLine(combat, language));
  }

  private async add(channelId: number, _invoker: TInvokerContext, { who }: CombatArgs): Promise<Answer> {
    const stored = await this.loadRunning(channelId);
    const name = (who ?? "").replaceAll("_", " ").trim();
    if (name === "" || name.length > MAX_NAME_LENGTH) {
      fail("COMBAT_BAD_NAME", (t) => t.server.combat.badName(MAX_NAME_LENGTH));
    }
    const combat = addParticipant(stored, { name }, this.randomBelow);
    await this.save(channelId, stored, combat);
    const card = combat.participants.find(({ card }) => !stored.participants.some((old) => old.card === card))!.card;
    return (language) => answersIn(language).added(name, card);
  }

  private async next(channelId: number): Promise<Answer> {
    const stored = await this.loadRunning(channelId);
    const combat = nextTurn(stored, this.randomBelow);
    await this.save(channelId, stored, combat);
    this.announceTurn(channelId, combat);
    return (language) => turnLine(combat, language);
  }

  private async swap(channelId: number, _invoker: TInvokerContext, args: CombatArgs): Promise<Answer> {
    const stored = await this.loadRunning(channelId);
    const combat = swapCards(stored, position(args.who), position(args.with));
    await this.save(channelId, stored, combat);
    const [first, second] = [args.who, args.with].map((word) => stored.participants[position(word) - 1]!.name);
    return (language) => answersIn(language).swapped(first!, second!);
  }

  private async end(channelId: number): Promise<Answer> {
    const stored = await this.loadRunning(channelId);
    await this.ctx.storage.delete(combatKey(channelId));
    await this.announceCombat(stored.voiceChannelId);
    try {
      const { chat, rounds } = TEXTS[this.languages.server()].server;
      const text = `<p>${chat.combatOver(strong(chat.initiative), rounds(stored.round))}</p>`;
      await this.ctx.messages.edit(stored.messageId, text, { previews: false });
      await this.ctx.messages.setComponents(stored.messageId, null);
      await this.ctx.messages.unpin(stored.messageId);
    } catch (error) {
      this.ctx.logger.error(`Could not close the tracker message: ${(error as Error).message}`);
    }
    return (language) => answersIn(language).combatOver(TEXTS[language].server.rounds(stored.round));
  }

  private async load(channelId: number): Promise<StoredCombat | undefined> {
    return this.ctx.storage.get<StoredCombat>(combatKey(channelId));
  }

  private async loadRunning(channelId: number): Promise<StoredCombat> {
    return (await this.load(channelId)) ?? fail("COMBAT_NOT_RUNNING", (t) => t.server.combat.notRunning);
  }

  /** Shows `combat` in the tracker message, then stores and announces it. */
  private async save(channelId: number, previous: StoredCombat, combat: Combat) {
    const messageId = await this.publish(channelId, previous, combat);
    await this.store(channelId, combat, messageId, previous.voiceChannelId);
  }

  private async store(channelId: number, combat: Combat, messageId: number, voiceChannelId: number | undefined) {
    // Two changes in the same millisecond still have an order.
    this.lastChange = Math.max(Date.now(), this.lastChange + 1);
    const stored: StoredCombat = { ...combat, messageId, voiceChannelId, updatedAt: this.lastChange };
    await this.ctx.storage.set(combatKey(channelId), stored);
    await this.announceCombat(voiceChannelId);
  }

  /** The combat clients in the voice channel show: the last changed one whose tracker channel still exists, since only there it can be ended. */
  private async combatIn(voiceChannelId: number): Promise<InitiativeProps | null> {
    const entries = await this.characters.listAll(STORAGE_PREFIX);
    const lastChangedFirst = entries
      .map(({ key, value }) => ({ channelId: Number(key.slice(STORAGE_PREFIX.length)), combat: value as StoredCombat }))
      .filter(({ combat }) => combat.voiceChannelId === voiceChannelId)
      .sort((a, b) => (b.combat.updatedAt ?? 0) - (a.combat.updatedAt ?? 0));
    for (const { channelId, combat } of lastChangedFirst) {
      if (await this.ctx.channels.get(channelId)) return initiativeProps(combat);
    }
    return null;
  }

  /**
   * Pushes what combat.state answers now. Read and pushed one after another per voice channel, so
   * a join and changes of two combats there cannot leave the older state as the last push.
   */
  async announceCombat(voiceChannelId: number | undefined) {
    if (voiceChannelId === undefined) return;
    await this.pushes.run(voiceChannelId, async () => {
      try {
        const combat = await this.combatIn(voiceChannelId);
        this.ctx.push.toVoiceChannel(voiceChannelId, { type: "combat", channelId: voiceChannelId, combat });
      } catch (error) {
        this.ctx.logger.error(`Combat push failed, what is stored stays: ${(error as Error).message}`);
      }
    });
  }

  private async publish(channelId: number, previous: StoredCombat, combat: Combat): Promise<number> {
    const { messageId } = previous;
    // A deleted tracker is replaced; the combat itself is kept.
    if (!(await this.ctx.messages.get(messageId))) return this.postTracker(channelId, combat);
    // Every text edit marks the message as edited, so an unchanged text is not sent again; a change of
    // the server's language therefore shows once the round or the turn changes the text.
    const language = this.languages.server();
    const text = trackerText(combat, language);
    if (text !== trackerText(previous, language)) await this.ctx.messages.edit(messageId, text, { previews: false });
    await this.ctx.messages.setComponents(messageId, [trackerComponent(combat)]);
    return messageId;
  }

  private async postTracker(channelId: number, combat: Combat): Promise<number> {
    const { messageId } = await this.ctx.messages.send(channelId, trackerText(combat, this.languages.server()), {
      previews: false,
      components: [trackerComponent(combat)],
    });
    try {
      await this.ctx.messages.pin(messageId);
    } catch (error) {
      this.ctx.logger.error(`Could not pin the tracker: ${(error as Error).message}`);
    }
    return messageId;
  }

  /** Voice users other than the game master, named after their active character when they have one. */
  private async voiceEntries(invoker: TInvokerContext): Promise<Entry[]> {
    if (invoker.currentVoiceChannelId === undefined) {
      fail("COMBAT_NOT_IN_VOICE", (t) => t.server.combat.notInVoice);
    }
    const userIds = voiceUserIds(this.ctx, invoker.currentVoiceChannelId!).filter((userId) => userId !== invoker.userId);
    const entries = await Promise.all(userIds.map((userId) => this.entryOf(userId)));
    return entries.filter((entry) => entry !== undefined);
  }

  private async entryOf(userId: number): Promise<Entry | undefined> {
    const user = await this.ctx.users.get(userId);
    if (!user) return undefined;
    const character = await this.characters.activeCharacterOf(userId);
    return { name: character?.name || user.name, userId };
  }

  /** Best effort: whoever is not a player, or fails to receive it, simply gets no notification. */
  private announceTurn(channelId: number, combat: Combat) {
    const { userId, name } = combat.participants[combat.current]!;
    if (userId === undefined) return;
    try {
      this.ctx.push.toUser(userId, { type: "yourTurn", channelId, name });
    } catch (error) {
      this.ctx.logger.error(`Turn push failed: ${(error as Error).message}`);
    }
  }
}

/** A position as typed: only plain digits count, anything else is rejected by swapCards. */
function position(word: string | undefined): number {
  return word !== undefined && /^\d+$/.test(word) ? Number(word) : Number.NaN;
}

/** The round and whose turn it is as message text; the whole order is only in the tracker component. */
export function trackerText(combat: Combat, language: Language): string {
  const { name } = combat.participants[combat.current]!;
  const { chat } = TEXTS[language].server;
  return `<p>${chat.tracker(strong(chat.initiative), combat.round, Bun.escapeHTML(name))}</p>`;
}

const strong = (text: string) => `<strong>${text}</strong>`;
const answersIn = (language: Language) => TEXTS[language].server.answers;

/** The game master's toast after start and next, plain text. */
function turnLine(combat: Combat, language: Language): string {
  return answersIn(language).turn(combat.round, combat.participants[combat.current]!.name);
}

/** Only what players may see: a stored combat holds more. */
const initiativeProps = ({ round, current, participants }: Combat): InitiativeProps => ({ round, current, participants });

export function trackerComponent(combat: Combat): TPluginMessageComponent {
  return { name: INITIATIVE_COMPONENT, props: initiativeProps(combat) };
}
