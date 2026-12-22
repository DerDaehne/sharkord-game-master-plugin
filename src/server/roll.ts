import { ChannelPermission, Permission, type PluginContext, type TCommandArg, type TInvokerContext } from "@sharkord/plugin-sdk";
import { randomInt } from "node:crypto";
import {
  ATTRIBUTE_CONDITION,
  CHECK_MODES,
  CHECK_ROLL_COMPONENT,
  CONDITION_ATTRIBUTE,
  DICE_ROLL_COMPONENT,
  type AttributeKey,
  type Character,
  type CheckArgs,
  type CheckMode,
  type ConditionKey,
  type GameMasterContract,
  type RestResult,
  type RollArgs,
  type RollPayload,
  type Skill,
  type Weapon,
} from "../contract";
import { findSkill, findWeapon, type SkillKey } from "../content";
import { combineModes, countDeathRoll, deathRollsDecided, marksAdvancement, MAX_CHECK_VALUE, MIN_CHECK_VALUE, rollCheck, type CheckOutcome, type CheckResult } from "../dice/check";
import { weaponDamage } from "../dice/damage";
import { cannotRoll, roll, type RollDie, type RollResult } from "../dice/dice";
import { gainsText, REST_KINDS, takeRest, type RestGains, type RestKind, type RestRequest, type RestRoll } from "../dice/rest";
import { TEXTS, TextError, type Language, type Texts } from "../texts";
import { CharacterStore, type Characters } from "./characters";
import { answerInCallerLanguage, inCallerLanguage, type Languages } from "./language";
import { gmUserIds, ROLL_PERMISSION } from "./rights";

type Context = PluginContext<GameMasterContract>;
/** The bane an active condition gave a check, and the boon or bane the player had chosen beside it. */
type ConditionBane = { condition: ConditionKey; chosen?: CheckMode };
/**
 * `mode` and `dice` are what falls; `bane` is what the message says about it.
 * `deathRoll`: a roll against CON that the message names so, and a Dragon or Demon in it counts twice.
 */
type Check = { value: number; mode?: CheckMode; dice?: number; bane?: ConditionBane; label?: string; deathRoll?: boolean };
/** A failed skill roll its roller may push: the same check again, for the character and skill it was rolled for. */
type Pushable = Check & { characterId: string; skillIndex: number; name: string };
type SkillRequest = Extract<RollPayload, { kind: "skill" }>;
type DamageRequest = Extract<RollPayload, { kind: "damage" }>;

/** Each refusal is made new when thrown: the caller's wrapper rewords the one it gets. */
const refusal = (code: string, sentence: (t: Texts) => string) => () => new TextError(code, sentence);
const CHECK_BAD_VALUE = refusal("CHECK_BAD_VALUE", (t) => t.server.roll.badValue(MIN_CHECK_VALUE, MAX_CHECK_VALUE));
const CHECK_BAD_MODE = refusal("CHECK_BAD_MODE", (t) => t.server.roll.badMode);
const CONDITION_KEYS = Object.keys(CONDITION_ATTRIBUTE).map((key) => `'${key}'`).join(" | ");
const ROLL_BAD_PAYLOAD = refusal("ROLL_BAD_PAYLOAD", (t) => t.server.roll.badPayload(CONDITION_KEYS));
const ROLL_NO_CHARACTER = refusal("ROLL_NO_CHARACTER", (t) => t.server.roll.noCharacter);
const ROLL_NO_SKILL = refusal("ROLL_NO_SKILL", (t) => t.server.roll.noSkill);
const ROLL_NO_WEAPON = refusal("ROLL_NO_WEAPON", (t) => t.server.roll.noWeapon);
const ROLL_NO_DAMAGE = refusal("ROLL_NO_DAMAGE", (t) => t.server.roll.noDamage);
const ROLL_NO_PUSH = refusal("ROLL_NO_PUSH", (t) => t.server.roll.noPush);
const ROLL_PUSH_TAKEN = refusal("ROLL_PUSH_TAKEN", (t) => t.server.roll.pushTaken);
const ROLL_NO_REST = refusal("ROLL_NO_REST", (t) => t.server.roll.noRest);
const ROLL_NOT_DYING = refusal("ROLL_NOT_DYING", (t) => t.server.roll.notDying);
const ROLL_DEATH_ROLLS_DONE = refusal("ROLL_DEATH_ROLLS_DONE", (t) => t.server.roll.deathRollsDone);
const ROLL_NO_CHANNEL = refusal("ROLL_NO_CHANNEL", (t) => t.server.roll.noChannel);
const ROLL_IN_DM = refusal("ROLL_IN_DM", (t) => t.server.roll.inDm);
const ROLL_NO_WRITE = refusal("ROLL_NO_WRITE", (t) => t.server.roll.noWrite);
// By its code, never its text: the wrapper rewords the text for the caller.
const isPushTaken = (error: unknown) => error instanceof TextError && error.prefix === "ROLL_PUSH_TAKEN";

export const fairDie: RollDie = (sides) => randomInt(1, sides + 1);

type CommandTexts = Texts["server"]["commands"];

// Last in both commands, so the other fields keep their positions.
const secretArg = (t: CommandTexts): TCommandArg => ({ name: "secret", type: "boolean", description: t.secret });

// The host splits a command at spaces and silently drops tokens beyond the
// declared args, so 2d6 + 1 typed in one line needs several slots and a fifth
// slot to notice that more was typed.
const rollArgs = (t: CommandTexts): TCommandArg[] => [
  { name: "term", type: "string", required: true, description: t.term },
  { name: "part2", type: "string", description: t.part2 },
  { name: "part3", type: "string", description: t.part3 },
  { name: "part4", type: "string", description: t.part4 },
  { name: "extra", type: "string", description: t.rollExtra },
  secretArg(t),
];

const checkArgs = (t: CommandTexts): TCommandArg[] => [
  { name: "value", type: "string", required: true, description: t.value(MIN_CHECK_VALUE, MAX_CHECK_VALUE) },
  { name: "mode", type: "string", description: t.mode },
  secretArg(t),
];

/** What the rolls work with: the host, the characters, the dice, the languages and each caller's failed roll to push. */
type Roller = {
  ctx: Context;
  store: CharacterStore;
  changeCharacter: Characters["changeCharacter"];
  rollDie: RollDie;
  languages: Languages;
  /** null: the caller's last roll left nothing to push; Taking: a push of it is on its way */
  pushable: Map<number, Pushable | Taking | null>;
};
/** Stands while a push waits, so any roll or push since replaces it and the push does not put its roll back. */
type Taking = { taking: Pushable };

export function registerRoll(
  ctx: Context,
  { gmRoleId, changeCharacter, languages }: Pick<Characters, "gmRoleId" | "changeCharacter" | "languages">,
  rollDie: RollDie = fairDie,
) {
  // ponytail: the failed rolls live in memory only, so a reload or restart forgets them; no expiry,
  // one stands until the caller's next roll through the action, and a push through the API may come
  // much later. Store it with a time if a stale push matters in play.
  const roller: Roller = { ctx, store: new CharacterStore(ctx), changeCharacter, rollDie, languages, pushable: new Map() };
  registerRollCommands(roller, gmRoleId);
  registerRollAction(roller);
}

function registerRollCommands(roller: Roller, gmRoleId: () => number) {
  const { ctx, rollDie, languages } = roller;
  // Read once: registering a command again would log an error per command, so a change shows after off and on.
  const t = TEXTS[languages.server()].server.commands;
  ctx.commands.register({
    name: "roll",
    description: t.roll,
    args: rollArgs(t),
    // Errors, help and this short answer reach only the caller; the roll itself is a plugin message.
    ephemeral: true,
    requiresPermission: ROLL_PERMISSION,
    executes: answerInCallerLanguage(languages, async (invoker, args: RollArgs) => {
      const notation = joinParts(args);
      const secret = args.secret === true;
      const result = secret ? roll(notation, rollDie) : await postRoll(roller, invoker, notation);
      if (secret) await pushSecretRoll(roller, invoker, gmRoleId(), () => rollText(result));
      return (language) => rollAnswer(result, language, secret);
    }),
  });

  ctx.commands.register({
    name: "check",
    description: t.check,
    args: checkArgs(t),
    ephemeral: true,
    requiresPermission: ROLL_PERMISSION,
    executes: answerInCallerLanguage(languages, async (invoker, args: CheckArgs) => {
      const check = readCheckArgs(args);
      const secret = args.secret === true;
      const result = secret ? rollCheck(check.value, check.mode, rollDie) : await postCheck(roller, invoker, check);
      if (secret) await pushSecretRoll(roller, invoker, gmRoleId(), (language) => checkAnswer(result, language));
      return (language) => checkAnswer(result, language, secret);
    }),
  });
}

function registerRollAction(roller: Roller) {
  const { ctx, languages } = roller;
  ctx.actions.register({
    name: "roll",
    description:
      "Rolls dice notation, or a check of a skill or the damage of a weapon of the caller's active character, into the caller's open channel; " +
      "or pushes the caller's last roll if it was a failed skill check; or makes and counts a death roll for that character; or rests it.",
    requiresPermission: ROLL_PERMISSION,
    executes: inCallerLanguage(languages, async (invoker, payload: unknown) => {
      const request = readPayload(payload);
      await assertCanWrite(ctx, invoker);
      if (request.kind === "push") return pushFailedRoll(roller, invoker, request.condition);
      if (request.kind === "skill") return rollSkill(roller, invoker, request);
      if (request.kind === "damage") return rollDamage(roller, invoker, request);
      if (request.kind === "deathRoll") return rollDeathRoll(roller, invoker, request.mode);
      if (request.kind === "rest") return restCharacter(roller, invoker, request);
      await postRoll(roller, invoker, request.notation);
      roller.pushable.set(invoker.userId, null);
      return undefined;
    }),
  });
}

/** The dice of a roll that `attribute` belongs to, with the bane of its condition while the stored character has that. */
function withCondition(chosen: CheckMode | undefined, { conditions }: Character, attribute: AttributeKey): Pick<Check, "mode" | "dice" | "bane"> {
  const condition = ATTRIBUTE_CONDITION[attribute];
  const active = conditions[condition];
  return { ...combineModes(chosen, active), bane: active ? { condition, chosen } : undefined };
}

/** Each roll that reaches the channel replaces the caller's last one, which only a failure leaves to push. */
async function rollSkill(roller: Roller, invoker: TInvokerContext, { skillIndex, mode }: SkillRequest): Promise<CheckResult> {
  const { store, pushable } = roller;
  const character = (await store.activeCharacterOf(invoker.userId)) ?? fail(ROLL_NO_CHARACTER);
  // ponytail: rolls the skill at this index now; one changed between showing and clicking rolls
  // the new one, and the sheet's "marked" sentence follows the outcome even if the mark was not
  // set. Add the expected name to the payload when that matters in play.
  const skill = character.skills[skillIndex] ?? fail(ROLL_NO_SKILL);
  const check = { value: skill.value, ...withCondition(mode, character, skill.attribute), label: skill.name.trim() || undefined };
  const result = await postCheck(roller, invoker, check);
  if (result.outcome === "failure") {
    pushable.set(invoker.userId, { ...check, characterId: character.id, skillIndex, name: skill.name });
  } else pushable.set(invoker.userId, null);
  if (marksAdvancement(result.outcome)) await markForAdvancement(roller, character.id, skillIndex, skill.name);
  return result;
}

/** Damage, damage bonus and the skill's attribute come from the stored character, never a notation from the client. */
async function rollDamage(roller: Roller, invoker: TInvokerContext, { weaponIndex, weaponName, skillIndex }: DamageRequest): Promise<RollResult> {
  const character = (await roller.store.activeCharacterOf(invoker.userId)) ?? fail(ROLL_NO_CHARACTER);
  const weapon = character.weapons[weaponIndex];
  if (weapon?.name !== weaponName) return fail(ROLL_NO_WEAPON);
  const notation = weaponDamage(character, weapon, chosenSkill(character.skills, weapon, skillIndex)) ?? fail(ROLL_NO_DAMAGE);
  const result = await postRoll(roller, invoker, notation, { weapon: weapon.name.trim() });
  roller.pushable.set(invoker.userId, null);
  return result;
}

/** Two at the same time may both pass the refusals and post; what counts is decided again as it is written. */
async function rollDeathRoll(roller: Roller, invoker: TInvokerContext, mode: CheckMode | undefined): Promise<CheckResult> {
  const character = (await roller.store.activeCharacterOf(invoker.userId)) ?? fail(ROLL_NO_CHARACTER);
  if (character.hp.current !== 0) fail(ROLL_NOT_DYING);
  if (deathRollsDecided(character.deathRolls)) fail(ROLL_DEATH_ROLLS_DONE);
  const result = await postCheck(roller, invoker, { value: character.attributes.CON, ...withCondition(mode, character, "CON"), deathRoll: true });
  roller.pushable.set(invoker.userId, null);
  await saveDeathRoll(roller, character.id, result.outcome);
  return result;
}

/** After the card is in the channel, like the mark for advancement: a failed write is logged, so the player does not roll again. */
async function saveDeathRoll({ ctx, changeCharacter }: Roller, characterId: string, outcome: CheckOutcome) {
  try {
    await changeCharacter(characterId, ({ hp, deathRolls }) =>
      hp.current === 0 && !deathRollsDecided(deathRolls) ? { deathRolls: countDeathRoll(deathRolls, outcome) } : undefined,
    );
  } catch (error) {
    ctx.logger.error(`Could not count a death roll of ${characterId}: ${(error as Error).message}`);
  }
}

/** The weapon skill picked for a weapon the catalog does not know; the catalog says it for every other one. */
function chosenSkill(skills: readonly Skill[], weapon: Weapon, skillIndex: number | undefined): SkillKey | undefined {
  if (skillIndex === undefined || findWeapon(weapon.name)) return undefined;
  const entry = findSkill(skills[skillIndex]?.name ?? "");
  return entry?.group === "weapon" ? entry.key : fail(ROLL_NO_SKILL);
}

/**
 * Takes the failed roll before the first await, so a second push at the same time finds none.
 * Only a condition that is already active puts it back, unless another roll came through the action
 * since, even one that left nothing to push.
 * Once the condition is saved it stays, even if the card cannot be sent.
 * The same dice fall as in the failed roll, for the same reason: conditions taken since, this one too, wait for the next roll.
 */
async function pushFailedRoll(roller: Roller, invoker: TInvokerContext, condition: ConditionKey): Promise<CheckResult> {
  const { changeCharacter, pushable } = roller;
  const { userId } = invoker;
  const entry = pushable.get(userId);
  const failed = entry && !("taking" in entry) ? entry : fail(ROLL_NO_PUSH);
  const taking: Taking = { taking: failed };
  pushable.set(userId, taking);
  const settle = (back?: Pushable) => {
    if (pushable.get(userId) !== taking) return;
    if (back) pushable.set(userId, back);
    else pushable.delete(userId);
  };
  const saved = await changeCharacter(failed.characterId, ({ conditions }) => {
    if (conditions[condition]) fail(ROLL_PUSH_TAKEN);
    return { conditions: { [condition]: true } };
  }).catch((error: unknown) => {
    settle(isPushTaken(error) ? failed : undefined);
    throw error;
  });
  settle();
  if (!saved) fail(ROLL_NO_CHARACTER);
  const result = await postCheck(roller, invoker, failed, condition);
  if (marksAdvancement(result.outcome)) await markForAdvancement(roller, failed.characterId, failed.skillIndex, failed.name);
  return result;
}

/**
 * The dice fall inside the character's queue, on the record that is saved, so a refusal rolls none and no change
 * made meanwhile is lost. Once saved the rest stands: a message that cannot be sent is logged and the caller told.
 */
async function restCharacter(roller: Roller, invoker: TInvokerContext, request: RestRequest): Promise<RestResult> {
  const { ctx, store, changeCharacter, pushable, rollDie } = roller;
  const { id } = (await store.activeCharacterOf(invoker.userId)) ?? fail(ROLL_NO_CHARACTER);
  let taken: ReturnType<typeof takeRest> | undefined;
  await changeCharacter(id, (character) => {
    if (character.hp.current === 0) fail(ROLL_NO_REST);
    taken = takeRest(character, request, rollDie);
    return taken.patch;
  });
  const { gains, rolls } = taken ?? fail(ROLL_NO_CHARACTER);
  pushable.set(invoker.userId, null);
  try {
    await postRest(roller, invoker, gains, rolls);
    return { ...gains, posted: true };
  } catch (error) {
    ctx.logger.error(`Could not post a rest of ${id}, it is saved: ${(error as Error).message}`);
    return { ...gains, posted: false };
  }
}

/** After the card is in the channel: a failed write is logged, so the sheet does not say "Not rolled" for a roll that stands. */
async function markForAdvancement({ ctx, changeCharacter }: Roller, characterId: string, skillIndex: number, name: string) {
  try {
    await changeCharacter(characterId, ({ skills }) => {
      const skill = skills[skillIndex];
      if (skill?.name !== name || skill.advancement) return undefined;
      return { skills: skills.with(skillIndex, { ...skill, advancement: true }) };
    });
  } catch (error) {
    ctx.logger.error(`Could not mark skill ${skillIndex} of ${characterId} for advancement: ${(error as Error).message}`);
  }
}

const fail = (refuse: () => TextError): never => {
  throw refuse();
};

function joinParts({ term, part2, part3, part4, extra }: RollArgs): string {
  if (extra !== undefined) throw cannotRoll((t) => t.server.dice.tooManyParts);
  return [term, part2, part3, part4].join("");
}

/** A whole number in digits only, so "+5", "1e1" or "0x10" are no value. */
function readCheckArgs({ value, mode }: CheckArgs): Check {
  const digits = value?.trim() ?? "";
  const number = Number(digits);
  if (!/^\d+$/.test(digits) || !isCheckValue(number)) fail(CHECK_BAD_VALUE);
  return { value: number, mode: readMode(mode) };
}

function readMode(text: string | undefined): CheckMode | undefined {
  const mode = text?.trim().toLowerCase() || undefined;
  if (mode === undefined || isCheckMode(mode)) return mode;
  return fail(CHECK_BAD_MODE);
}

const isCheckValue = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= MIN_CHECK_VALUE && (value as number) <= MAX_CHECK_VALUE;
const isCheckMode = (mode: unknown): mode is CheckMode => (CHECK_MODES as readonly unknown[]).includes(mode);
const isRestKind = (rest: unknown): rest is RestKind => (REST_KINDS as readonly unknown[]).includes(rest);
const isIndex = (index: unknown): index is number => Number.isInteger(index) && (index as number) >= 0;
// Own keys only: "toString" or "__proto__" are in every object, but no condition.
const isCondition = (condition: unknown): condition is ConditionKey => typeof condition === "string" && Object.hasOwn(CONDITION_ATTRIBUTE, condition);

/** Indexes are the only numbers a client sends; values, damage and names come from the stored character. */
function readPayload(payload: unknown): RollPayload {
  const { kind, notation, skillIndex, mode, condition, weaponIndex, weaponName, rest, tended } = (payload ?? {}) as Partial<Record<string, unknown>>;
  if (kind === "dice" && typeof notation === "string") return { kind, notation };
  if (kind === "skill" && isIndex(skillIndex) && (mode === undefined || isCheckMode(mode))) return { kind, skillIndex, mode };
  if (kind === "push" && isCondition(condition)) return { kind, condition };
  if (kind === "damage" && isIndex(weaponIndex) && typeof weaponName === "string" && (skillIndex === undefined || isIndex(skillIndex))) {
    return { kind, weaponIndex, weaponName, skillIndex };
  }
  if (kind === "deathRoll" && (mode === undefined || isCheckMode(mode))) return { kind, mode };
  if (kind === "rest" && isRestKind(rest) && (condition === undefined || isCondition(condition)) && (tended === undefined || typeof tended === "boolean")) {
    return { kind, rest, condition, tended };
  }
  return fail(ROLL_BAD_PAYLOAD);
}

// The channel's text is in the server's language, read as it is sent, so a change holds for the next message.
/** `damage`: the weapon a damage roll is for, which the message names. */
async function postRoll({ ctx, rollDie, languages }: Roller, invoker: TInvokerContext, notation: string, damage?: { weapon: string }): Promise<RollResult> {
  const channelId = await openChannel(ctx, invoker);
  const result = roll(notation, rollDie);
  const language = languages.server();
  await ctx.messages.send(channelId, describeRoll(await rollerName(ctx, invoker, language), result, language, damage), {
    parentMessageId: invoker.parentMessageId,
    previews: false,
    components: [{ name: DICE_ROLL_COMPONENT, props: result }],
  });
  return result;
}

async function postRest({ ctx, languages }: Roller, invoker: TInvokerContext, gains: RestGains, rolls: RestRoll[]) {
  const channelId = await openChannel(ctx, invoker);
  const language = languages.server();
  await ctx.messages.send(channelId, describeRest(await rollerName(ctx, invoker, language), gains, rolls, language), {
    parentMessageId: invoker.parentMessageId,
    previews: false,
    components: rolls.map((props) => ({ name: DICE_ROLL_COMPONENT, props })),
  });
}

/** `taken`: the condition a push took, which the message names. */
async function postCheck({ ctx, rollDie, languages }: Roller, invoker: TInvokerContext, check: Check, taken?: ConditionKey): Promise<CheckResult> {
  const channelId = await openChannel(ctx, invoker);
  const result = rollCheck(check.value, check.mode, rollDie, check.dice);
  const language = languages.server();
  await ctx.messages.send(channelId, describeCheck(await rollerName(ctx, invoker, language), result, language, check, taken), {
    parentMessageId: invoker.parentMessageId,
    previews: false,
    components: [{ name: CHECK_ROLL_COMPONENT, props: result }],
  });
  return result;
}

/**
 * Every roll into a channel asks here before a die falls or anything is saved.
 * The host hides direct messages from a plugin and refuses its messages there; asked without the
 * caller's id, so a channel the caller cannot see is not taken for one.
 */
async function openChannel(ctx: Context, invoker: TInvokerContext): Promise<number> {
  const channelId = invoker.channelId ?? fail(ROLL_NO_CHANNEL);
  if (!(await ctx.channels.get(channelId))) fail(ROLL_IN_DM);
  return channelId;
}

// The host checks this before a command runs, but lets an action through with the right to view
// the channel alone, and the plugin's messages.send asks no rights at all.
async function assertCanWrite(ctx: Context, invoker: TInvokerContext) {
  const channelId = await openChannel(ctx, invoker);
  const canWrite =
    (await ctx.permissions.userCan(invoker.userId, Permission.SEND_MESSAGES)) &&
    (await ctx.permissions.userCanInChannel(invoker.userId, channelId, ChannelPermission.SEND_MESSAGES));
  if (!canWrite) fail(ROLL_NO_WRITE);
}

async function rollerName(ctx: Context, invoker: TInvokerContext, language: Language): Promise<string> {
  const user = await ctx.users.get(invoker.userId);
  return user?.name ?? TEXTS[language].server.chat.unknownUser(invoker.userId);
}

/**
 * One push to each game master, the roller too if a game master; nothing goes to the channel. It reaches
 * others than the roller, so it is in the server's language, like the channel.
 */
async function pushSecretRoll({ ctx, languages }: Roller, invoker: TInvokerContext, gmRoleId: number, text: (language: Language) => string) {
  const lang = languages.server();
  const name = await rollerName(ctx, invoker, lang);
  ctx.push.toUsers(gmUserIds(await ctx.users.list(), gmRoleId), { type: "secretRoll", userId: invoker.userId, name, text: text(lang), lang });
}

const strong = (text: string | number) => `<strong>${text}</strong>`;

/** Who rolled what and the total; the single dice are only in the dice component. */
export function describeRoll(name: string, { notation, total }: RollResult, language: Language, damage?: { weapon: string }): string {
  const { chat } = TEXTS[language].server;
  const who = strong(Bun.escapeHTML(name));
  if (!damage) return `<p>${chat.rolled(who, notation, strong(total))}</p>`;
  return `<p>${chat.damageRolled(who, Bun.escapeHTML(damage.weapon) || chat.aWeapon, notation, strong(total))}</p>`;
}

/** Who rested how, what each pool's dice showed and what the character really gained. */
export function describeRest(name: string, gains: RestGains, rolls: RestRoll[], language: Language): string {
  const t = TEXTS[language];
  const dice = rolls.map((result) => `${t.pools[result.pool]} ${rollText(result)}`).join(", ");
  const rest = t.rest.kinds[gains.rest];
  return `<p>${t.server.chat.rested(strong(Bun.escapeHTML(name)), dice ? `${rest} (${dice})` : rest, strong(gainsText(t, gains)))}</p>`;
}

/** "2d6+1 = 8", plain text. */
const rollText = (result: RollResult) => `${result.notation} = ${result.total}`;

/** The caller's toast, plain text. */
export function rollAnswer(result: RollResult, language: Language, secret = false): string {
  const { answers } = TEXTS[language].server;
  const answer = answers.rolled(rollText(result));
  return secret ? `${answer}. ${answers.secretHint}` : answer;
}

/** "against 12 with a boon: 15 and 1, kept 1."; `attribute` stands before the value it names, `bane` gives the reason. */
function checkLine({ value, mode, rolls, keptIndex }: CheckResult, language: Language, attribute?: AttributeKey, bane?: ConditionBane): string {
  const { attributes, conditions, server: { check } } = TEXTS[language];
  const against = attribute ? `${attributes[attribute]} ${value}` : `${value}`;
  const dice = rolls.length === 1 ? `${rolls[0]}` : check.severalDice(rolls.slice(0, -1).join(", "), rolls.at(-1)!, rolls[keptIndex]!);
  if (bane) return check.withCondition[bane.chosen ?? "none"](against, conditions[bane.condition], dice);
  return mode ? check.againstWith(against, check.modes[mode], dice) : check.against(against, dice);
}

/** Everything the check card draws, as text for readers who see no plugin cards; a push also names the condition it took. */
export function describeCheck(name: string, result: CheckResult, language: Language, { label, deathRoll, bane }: Pick<Check, "label" | "deathRoll" | "bane">, taken?: ConditionKey): string {
  const t = TEXTS[language];
  const { chat, check } = t.server;
  const who = strong(Bun.escapeHTML(name));
  const what = label === undefined ? (deathRoll ? chat.aDeathRoll : chat.aCheck) : Bun.escapeHTML(label);
  const line = checkLine(result, language, deathRoll ? "CON" : undefined, bane);
  const outcome = strong((deathRoll ? check.deathRollOutcomes : check.outcomes)[result.outcome]);
  if (taken === undefined) return `<p>${chat.checkRolled(who, what, line, outcome)}</p>`;
  return `<p>${chat.checkPushed(who, what, t.conditions[taken], line, outcome)}</p>`;
}

/** The caller's toast for a check, plain text. */
export function checkAnswer(result: CheckResult, language: Language, secret = false): string {
  const { answers, check } = TEXTS[language].server;
  const answer = answers.check(checkLine(result, language), check.outcomes[result.outcome]);
  return secret ? `${answer} ${answers.secretHint}` : answer;
}
