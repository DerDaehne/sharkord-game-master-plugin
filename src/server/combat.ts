import type { PluginContext, TCommandArg, TInvokerContext, TPluginMessageComponent } from "@sharkord/plugin-sdk";
import { randomInt } from "node:crypto";
import { INITIATIVE_COMPONENT, type CombatArgs, type GameMasterContract, type InitiativeProps } from "../contract";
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
import { CharacterStore, voiceUserIds } from "./characters";
import { COMBAT_PERMISSION, isGm } from "./rights";
import type { WriteQueue } from "./write-queue";

type Context = PluginContext<GameMasterContract>;
type StoredCombat = Combat & { messageId: number };
type Subcommand = "start" | "add" | "next" | "swap" | "end";

const STORAGE_PREFIX = "combat:";
const combatKey = (channelId: number) => `${STORAGE_PREFIX}${channelId}`;
const HELP = "Fill in sub: start, add (with who = name), next, swap (who and with = positions) or end.";

// The host splits a command at spaces and silently drops tokens beyond the
// declared args, so a fourth slot is declared only to notice that more was typed.
const COMBAT_ARGS: TCommandArg[] = [
  { name: "sub", type: "string", required: true, description: "start takes no names (it uses your voice channel), add, next, swap or end" },
  { name: "who", type: "string", description: "add: the name (underscore for a space), only after start; swap: first position" },
  { name: "with", type: "string", description: "swap: second position" },
  { name: "extra", type: "string", description: "Leave empty: a combat command has at most three words" },
];

/** How many of `who` and `with` each subcommand takes. */
const ARGUMENT_COUNT: Record<Subcommand, number> = { start: 0, add: 1, next: 0, swap: 2, end: 0 };

const fail = (code: string, message: string): never => {
  throw new CombatError(code, message);
};

export function registerCombat(ctx: Context, queue: WriteQueue, gmRoleId: () => number, randomBelow: RandomBelow = randomInt) {
  const combat = new CombatCommand(ctx, queue, gmRoleId, randomBelow);
  ctx.commands.register({
    name: "db-combat",
    // No example in the description: see the roll command.
    description: "Game master: run the initiative order",
    args: COMBAT_ARGS,
    // Errors, help and the short answers reach only the game master; the tracker is a plugin message.
    ephemeral: true,
    requiresPermission: COMBAT_PERMISSION,
    executes: combat.execute,
  });
}

class CombatCommand {
  private readonly characters: CharacterStore;

  constructor(
    private readonly ctx: Context,
    private readonly queue: WriteQueue,
    private readonly gmRoleId: () => number,
    private readonly randomBelow: RandomBelow,
  ) {
    this.characters = new CharacterStore(ctx);
  }

  execute = async (invoker: TInvokerContext, args: CombatArgs): Promise<string> => {
    // The rights check comes first, so nobody else learns anything about a combat.
    const user = await this.ctx.users.get(invoker.userId);
    if (!user || !isGm(user.roleIds, this.gmRoleId())) fail("COMBAT_NOT_GM", "Only the game master controls the combat.");
    const sub = this.readSubcommand(args);
    if (invoker.channelId === undefined) fail("COMBAT_NO_CHANNEL", "No channel is open. Open a text channel and try again.");
    const channelId = invoker.channelId!;
    // The host hides direct messages from a plugin and refuses its messages there, so the tracker could not be posted.
    if (!(await this.ctx.channels.get(channelId))) {
      fail("COMBAT_IN_DM", "A combat cannot run in a direct message. Open a text channel and try again.");
    }
    return this.queue.run(channelId, () => this[sub](channelId, invoker, args));
  };

  private readSubcommand({ sub, who, with: second, extra }: CombatArgs): Subcommand {
    if (!sub || !Object.hasOwn(ARGUMENT_COUNT, sub)) return fail("COMBAT_BAD_SUBCOMMAND", `Unknown subcommand. ${HELP}`);
    const given = [who, second].filter((word) => word !== undefined).length;
    if (sub === "start" && (given > 0 || extra !== undefined)) {
      fail(
        "COMBAT_START_TAKES_NO_NAMES",
        "Start takes no names: it adds everyone in your voice channel (the game master does not count). Add opponents and NPCs afterwards with /db-combat, sub = add, who = <name>.",
      );
    }
    if (extra !== undefined || given > ARGUMENT_COUNT[sub as Subcommand]) {
      fail("COMBAT_TOO_MANY_WORDS", `Too many words for ${sub}. ${HELP} Write a name with spaces using underscores.`);
    }
    return sub as Subcommand;
  }

  private async start(channelId: number, invoker: TInvokerContext): Promise<string> {
    if (invoker.parentMessageId !== undefined) {
      fail("COMBAT_IN_THREAD", "A thread message cannot be pinned. Start the combat in the channel, not in a thread.");
    }
    if (await this.load(channelId)) fail("COMBAT_RUNNING", "A combat is already running in this channel. End it first: /db-combat, sub = end.");
    const combat = startCombat(await this.voiceEntries(invoker), this.randomBelow);
    const messageId = await this.postTracker(channelId, combat);
    await this.ctx.storage.set(combatKey(channelId), { ...combat, messageId });
    return `Combat started. ${turnLine(combat)}`;
  }

  private async add(channelId: number, _invoker: TInvokerContext, { who }: CombatArgs): Promise<string> {
    const stored = await this.loadRunning(channelId);
    const name = (who ?? "").replaceAll("_", " ").trim();
    if (name === "" || name.length > MAX_NAME_LENGTH) {
      fail("COMBAT_BAD_NAME", `A name needs 1 to ${MAX_NAME_LENGTH} characters, e.g. who = Goblin_Chief.`);
    }
    const combat = addParticipant(stored, { name }, this.randomBelow);
    await this.save(channelId, stored, combat);
    const card = combat.participants.find(({ card }) => !stored.participants.some((old) => old.card === card))!.card;
    return `Added ${name} with card ${card}`;
  }

  private async next(channelId: number): Promise<string> {
    const stored = await this.loadRunning(channelId);
    const combat = nextTurn(stored, this.randomBelow);
    await this.save(channelId, stored, combat);
    this.announceTurn(channelId, combat);
    return turnLine(combat);
  }

  private async swap(channelId: number, _invoker: TInvokerContext, args: CombatArgs): Promise<string> {
    const stored = await this.loadRunning(channelId);
    const combat = swapCards(stored, position(args.who), position(args.with));
    await this.save(channelId, stored, combat);
    const [first, second] = [args.who, args.with].map((word) => stored.participants[position(word) - 1]!.name);
    return `Swapped the cards of ${first} and ${second}`;
  }

  private async end(channelId: number): Promise<string> {
    const stored = await this.loadRunning(channelId);
    await this.ctx.storage.delete(combatKey(channelId));
    try {
      const text = `<p><strong>Initiative</strong>, combat over after ${rounds(stored.round)}</p>`;
      await this.ctx.messages.edit(stored.messageId, text, { previews: false });
      await this.ctx.messages.setComponents(stored.messageId, null);
      await this.ctx.messages.unpin(stored.messageId);
    } catch (error) {
      this.ctx.logger.error(`Could not close the tracker message: ${(error as Error).message}`);
    }
    return `Combat over after ${rounds(stored.round)}`;
  }

  private async load(channelId: number): Promise<StoredCombat | undefined> {
    return this.ctx.storage.get<StoredCombat>(combatKey(channelId));
  }

  private async loadRunning(channelId: number): Promise<StoredCombat> {
    return (await this.load(channelId)) ?? fail("COMBAT_NOT_RUNNING", "No combat is running in this channel. Start one: /db-combat, sub = start.");
  }

  /** Shows `combat` in the tracker message, then stores it. */
  private async save(channelId: number, previous: StoredCombat, combat: Combat) {
    const messageId = await this.publish(channelId, previous, combat);
    await this.ctx.storage.set(combatKey(channelId), { ...combat, messageId });
  }

  private async publish(channelId: number, previous: StoredCombat, combat: Combat): Promise<number> {
    const { messageId } = previous;
    // A deleted tracker is replaced; the combat itself is kept.
    if (!(await this.ctx.messages.get(messageId))) return this.postTracker(channelId, combat);
    // Every text edit marks the message as edited, so an unchanged text is not sent again.
    const text = trackerText(combat);
    if (text !== trackerText(previous)) await this.ctx.messages.edit(messageId, text, { previews: false });
    await this.ctx.messages.setComponents(messageId, [trackerComponent(combat)]);
    return messageId;
  }

  private async postTracker(channelId: number, combat: Combat): Promise<number> {
    const { messageId } = await this.ctx.messages.send(channelId, trackerText(combat), {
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
      fail("COMBAT_NOT_IN_VOICE", "Join the voice channel of your players first. The combat starts with the people in it.");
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
export function trackerText(combat: Combat): string {
  const { name } = combat.participants[combat.current]!;
  return `<p><strong>Initiative</strong>, round ${combat.round}: ${Bun.escapeHTML(name)} is up</p>`;
}

/** The game master's toast after start and next, plain text. */
function turnLine(combat: Combat): string {
  return `Round ${combat.round}: ${combat.participants[combat.current]!.name} is up`;
}

const rounds = (count: number) => `${count} round${count === 1 ? "" : "s"}`;

export function trackerComponent(combat: Combat): TPluginMessageComponent {
  const props: InitiativeProps = { round: combat.round, current: combat.current, participants: combat.participants };
  return { name: INITIATIVE_COMPONENT, props };
}
