import type { PluginContext, TCommandArg, TInvokerContext } from "@sharkord/plugin-sdk";
import { randomInt } from "node:crypto";
import { DICE_ROLL_COMPONENT, type GameMasterContract, type RollArgs } from "../contract";
import { DiceNotationError, roll, ROLL_HELP, type RollDie, type RollResult } from "../dice/dice";

type Context = PluginContext<GameMasterContract>;

export const fairDie: RollDie = (sides) => randomInt(1, sides + 1);

// The host splits a command at spaces and silently drops tokens beyond the
// declared args, so 2d6 + 1 typed in one line needs several slots and a fifth
// slot to notice that more was typed.
const ROLL_ARGS: TCommandArg[] = [
  { name: "term", type: "string", required: true, description: "Dice, e.g. 2d6+1" },
  { name: "part2", type: "string", description: "Optional, e.g. + 1" },
  { name: "part3", type: "string", description: "Optional, e.g. 1" },
  { name: "part4", type: "string", description: "Optional" },
  { name: "extra", type: "string", description: "Leave empty: a roll has at most four parts" },
];

export function registerRoll(ctx: Context, rollDie: RollDie = fairDie) {
  ctx.commands.register({
    name: "db-roll",
    // The composer offers every command whose description contains the typed line, and
    // choosing it drops what was typed; so no description shows a command with arguments.
    description: "Roll dice for everyone in the channel",
    args: ROLL_ARGS,
    // Errors, help and this short answer reach only the caller; the roll itself is a plugin message.
    ephemeral: true,
    executes: async (invoker, args) => rollAnswer(await postRoll(ctx, invoker, joinParts(args), rollDie)),
  });

  ctx.actions.register({
    name: "roll",
    description: "Rolls dice notation into the caller's open channel.",
    executes: async (invoker, payload) => {
      await postRoll(ctx, invoker, readNotation(payload), rollDie);
    },
  });
}

function joinParts({ term, part2, part3, part4, extra }: RollArgs): string {
  if (extra !== undefined) {
    throw new DiceNotationError(`Cannot roll: a roll has at most four parts. ${ROLL_HELP}`);
  }
  return [term, part2, part3, part4].join("");
}

function readNotation(payload: unknown): string {
  const { kind, notation } = (payload ?? {}) as Partial<Record<string, unknown>>;
  if (kind !== "dice" || typeof notation !== "string") {
    throw new Error("ROLL_BAD_PAYLOAD: Expected { kind: 'dice', notation: string }. Send dice notation such as 2d6+1.");
  }
  return notation;
}

async function postRoll(ctx: Context, invoker: TInvokerContext, notation: string, rollDie: RollDie): Promise<RollResult> {
  if (invoker.channelId === undefined) {
    throw new Error("ROLL_NO_CHANNEL: No channel is open. Open a text channel and roll again.");
  }
  const result = roll(notation, rollDie);
  const user = await ctx.users.get(invoker.userId);
  const name = user?.name ?? `User ${invoker.userId}`;

  await ctx.messages.send(invoker.channelId, describeRoll(name, result), {
    parentMessageId: invoker.parentMessageId,
    previews: false,
    components: [{ name: DICE_ROLL_COMPONENT, props: result }],
  });
  return result;
}

/** Who rolled what and the total; the single dice are only in the dice component. */
export function describeRoll(name: string, result: RollResult): string {
  return `<p><strong>${Bun.escapeHTML(name)}</strong> rolled ${result.notation} = <strong>${result.total}</strong></p>`;
}

/** The caller's toast, plain text. */
export function rollAnswer(result: RollResult): string {
  return `Rolled ${result.notation} = ${result.total}`;
}
