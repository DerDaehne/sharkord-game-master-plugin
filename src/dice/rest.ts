// The three rests: what is rolled, what the character gains and how that reads.
// The sheet names the dice and the server rolls them, so both work it out here.
import { CONDITION_ATTRIBUTE, type Character, type CharacterPatch, type ConditionKey } from "../contract";
import type { Texts } from "../texts";
import { roll, type RollDie, type RollResult } from "./dice";

export const REST_KINDS = ["round", "stretch", "shift"] as const;
export type RestKind = (typeof REST_KINDS)[number];
/** `condition` and `tended` (someone tends to the character) count for a stretch rest only. */
export type RestRequest = { rest: RestKind; condition?: ConditionKey; tended?: boolean };
type RestPool = "hp" | "wp";
/** The points a rest really added, up to the maximum (`hp` absent where the rest gives none), and the conditions it healed. */
export type RestGains = { rest: RestKind; hp?: number; wp: number; healed: ConditionKey[] };
export type RestRoll = RollResult & { pool: RestPool };

/** The dice of a rest by the pool they refill; a shift rest has none, it refills everything. */
export function restDice({ rest, tended }: Pick<RestRequest, "rest" | "tended">): { hp?: string; wp?: string } {
  if (rest === "round") return { wp: "d6" };
  if (rest === "stretch") return { hp: tended ? "2d6" : "d6", wp: "d6" };
  return {};
}

/** Rolls the rest for the character as given and says what to save. */
export function takeRest(character: Character, request: RestRequest, rollDie: RollDie): { patch: CharacterPatch; gains: RestGains; rolls: RestRoll[] } {
  const { rest, condition } = request;
  const dice = restDice(request);
  const rolls = (["hp", "wp"] as const).flatMap((pool): RestRoll[] => (dice[pool] ? [{ pool, ...roll(dice[pool], rollDie) }] : []));
  const gain = (pool: RestPool) => {
    const { current, max } = character[pool];
    const missing = max - current;
    return rest === "shift" ? missing : Math.min(missing, rolls.find((rolled) => rolled.pool === pool)?.total ?? 0);
  };
  const active = (Object.keys(CONDITION_ATTRIBUTE) as ConditionKey[]).filter((key) => character.conditions[key]);
  const healed = rest === "shift" ? active : active.filter((key) => rest === "stretch" && key === condition);
  const [hp, wp] = [rest === "round" ? undefined : gain("hp"), gain("wp")];
  const patch: CharacterPatch = {
    wp: { current: character.wp.current + wp },
    ...(hp !== undefined && { hp: { current: character.hp.current + hp } }),
    ...(healed.length > 0 && { conditions: Object.fromEntries(healed.map((key) => [key, false])) }),
  };
  return { patch, gains: { rest, ...(hp !== undefined && { hp }), wp, healed }, rolls };
}

/** "+4 HP, +2 WP, no longer scared". */
export function gainsText(t: Texts, { hp, wp, healed }: RestGains): string {
  const parts = hp === undefined ? [] : [`+${hp} ${t.pools.hp}`];
  parts.push(`+${wp} ${t.pools.wp}`);
  if (healed.length > 0) parts.push(t.rest.healed(healed.map((key) => t.conditions[key].toLowerCase()).join(", ")));
  return parts.join(", ");
}
