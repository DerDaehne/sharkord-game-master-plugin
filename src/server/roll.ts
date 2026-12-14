import type { PluginContext, TCommandArg, TInvokerContext } from "@sharkord/plugin-sdk";
import { randomInt } from "node:crypto";
import { DICE_ROLL_COMPONENT, type GameMasterContract, type RollArgs } from "../contract";
import { DiceNotationError, roll, ROLL_HELP, type RolledTerm, type RollDie, type RollResult } from "../dice/dice";

type Context = PluginContext<GameMasterContract>;

export const fairDie: RollDie = (sides) => randomInt(1, sides + 1);

// The host splits a command at spaces and silently drops tokens beyond the
// declared args, so "/roll 2d6 + 1" needs several slots and a fifth slot to
// notice that more was typed.
const ROLL_ARGS: TCommandArg[] = [
  { name: "term", type: "string", required: true, description: "Dice, e.g. 2d6+1" },
  { name: "part2", type: "string", description: "More of the roll, e.g. + 1" },
  { name: "part3", type: "string", description: "More of the roll" },
  { name: "part4", type: "string", description: "More of the roll" },
  { name: "extra", type: "string", description: "Leave empty: a roll has at most four parts" },
];

export function registerRoll(ctx: Context, rollDie: RollDie = fairDie) {
  ctx.commands.register({
    name: "roll",
    description: "Roll dice for everyone in the channel, e.g. /roll 2d6+1",
    args: ROLL_ARGS,
    // Errors and help reach only the caller; the roll itself is a plugin message.
    ephemeral: true,
    executes: async (invoker, args) => postRoll(ctx, invoker, joinParts(args), rollDie),
  });

  ctx.actions.register({
    name: "roll",
    description: "Rolls dice notation into the caller's open channel.",
    executes: async (invoker, payload) => postRoll(ctx, invoker, readNotation(payload), rollDie),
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
    throw new Error("ROLL_BAD_PAYLOAD: expected { kind: 'dice', notation: string }; send dice notation such as 2d6+1");
  }
  return notation;
}

async function postRoll(ctx: Context, invoker: TInvokerContext, notation: string, rollDie: RollDie) {
  if (invoker.channelId === undefined) {
    throw new Error("ROLL_NO_CHANNEL: no channel is open; open a text channel and roll again");
  }
  const result = roll(notation, rollDie);
  const user = await ctx.users.get(invoker.userId);
  const name = user?.name ?? `User ${invoker.userId}`;

  await ctx.messages.send(invoker.channelId, describeRoll(name, result), {
    parentMessageId: invoker.parentMessageId,
    previews: false,
    components: [{ name: DICE_ROLL_COMPONENT, props: result }],
  });
}

/** The roll as message text, readable without the dice component. */
export function describeRoll(name: string, result: RollResult): string {
  const terms = result.terms.map((term, index) => describeTerm(term, index === 0)).join(" ");
  return `<p><strong>${Bun.escapeHTML(name)}</strong> rolled ${result.notation}: ${terms} = <strong>${result.total}</strong></p>`;
}

function describeTerm(term: RolledTerm, first: boolean): string {
  const negative = term.kind === "dice" ? term.sign < 0 : term.value < 0;
  const body = term.kind === "dice" ? `[${term.rolls.join(", ")}]` : String(Math.abs(term.value));
  if (negative) return `- ${body}`;
  return first ? body : `+ ${body}`;
}
