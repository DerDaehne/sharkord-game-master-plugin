import type { CheckResult } from "./dice/check";
import type { RollResult } from "./dice/dice";
import type { RestGains, RestRequest } from "./dice/rest";
import { LANGUAGES, TEXTS, worded, type Language, type Texts } from "./texts";

// Shared by server and client; PluginContext<C> and createCallAction<C> check
// it against TPluginContract.
export type GameMasterContract = {
  actions: {
    ping: { payload: void; response: string };
    /** a skill roll, a push, a death roll and a damage roll answer with what the card shows, a rest with what it gave, taking back with what it could not undo, a dice roll with nothing */
    roll: { payload: RollPayload; response: Undoable<CheckResult | RollResult | RestResult> | TakenBack | undefined };
    "char.create": { payload: CharacterPatch & { name: string }; response: CharacterView };
    "char.get": { payload: { characterId: string }; response: CharacterView };
    "char.listMine": { payload: void; response: CharacterView[] };
    "char.listParty": { payload: { voiceOnly: boolean }; response: CharacterView[] };
    /** with `expected`, saved only while each field it names still holds that value, else refused (isCharChanged) */
    "char.update": { payload: { characterId: string; patch: CharacterPatch; expected?: CharacterPatch }; response: CharacterView };
    "char.delete": { payload: { characterId: string }; response: void };
    "char.setActive": { payload: { characterId: string | null }; response: void };
    "char.voiceState": { payload: { channelId: number }; response: VoiceStateEntry[] };
    /** the combat that runs in the caller's voice channel `channelId`, the last changed one if there are several */
    "combat.state": { payload: { channelId: number }; response: InitiativeProps | null };
    /** stores `language` as the caller's choice unless they have one */
    "language.adopt": { payload: { language: Language }; response: void };
  };
  commands: {
    roll: { args: RollArgs; response: string };
    check: { args: CheckArgs; response: string };
    combat: { args: CombatArgs; response: string };
    "help-gamemaster": { args: void; response: string };
  };
  push: CharacterPush | CombatPush | SecretRollPush;
  /** each user's own; any client may write any value here, so a reader checks it with isLanguage */
  userData: { language?: Language };
};

/** `/combat` with `sub`, `who` and `with`; `extra` only catches a fourth token, which is refused. */
export type CombatArgs = { sub?: string; who?: string; with?: string; extra?: string };

/** Name of the message component that draws the initiative order. */
export const INITIATIVE_COMPONENT = "initiative-tracker";

/** What the tracker component draws; every reader of the channel and everyone in the combat's voice channel sees it. */
export type InitiativeProps = {
  round: number;
  /** index into `participants`, which are sorted by card, lowest first */
  current: number;
  participants: { name: string; card: number; userId?: number }[];
};

export type CombatPush =
  /** sent to the one user whose turn it is; `channelId` is the tracker's channel */
  | { type: "yourTurn"; channelId: number; name: string }
  /** sent to everyone in the voice channel `channelId` after each change: what combat.state answers there now */
  | { type: "combat"; channelId: number; combat: InitiativeProps | null };

/**
 * A roll with `secret`, sent to every game master; `text` is plain text in the server's language `lang`,
 * the roller's answer holds the same roll in the roller's language.
 */
export type SecretRollPush = { type: "secretRoll"; userId: number; name: string; text: string; lang: Language };

export const CHECK_MODES = ["boon", "bane"] as const;
export type CheckMode = (typeof CHECK_MODES)[number];

/**
 * `skillIndex` points into the skills of the caller's active character; the server reads value and name from the stored record.
 * `push` rolls the caller's last skill roll again if it failed, and the character who rolled it takes `condition`.
 * `damage` rolls the damage stored for the weapon at `weaponIndex`, refused if another name than `weaponName` stands there;
 * its `skillIndex` is the weapon skill whose attribute gives the damage bonus, read only for a weapon the catalog does not know.
 * `deathRoll` rolls against the CON of the caller's active character, at 0 HP and undecided only, and counts the outcome in its deathRolls.
 * `rest` rests the caller's active character; the server rolls and saves what it gains.
 * `takeBack` undoes what the caller's last roll changed, if `rollId` still names it, and marks its message.
 */
export type RollPayload =
  | { kind: "dice"; notation: string }
  | { kind: "skill"; skillIndex: number; mode?: CheckMode }
  | { kind: "push"; condition: ConditionKey }
  | { kind: "damage"; weaponIndex: number; weaponName: string; skillIndex?: number }
  | { kind: "deathRoll"; mode?: CheckMode }
  | ({ kind: "rest" } & RestRequest)
  | { kind: "takeBack"; rollId: string };

/** A roll's answer with the id that takes it back. */
export type Undoable<T> = T & { rollId: string };

/** A value a roll may change: the current HP or WP, a count of death rolls, a condition or the mark for advancement of the skill named. */
export type RolledValue = "hp" | "wp" | keyof DeathRolls | ConditionKey | { advancement: string };

/** `kept`: what someone changed since the roll, so it stayed; `marked` is false when the roll's message could not be changed. */
export type TakenBack = { kept: RolledValue[]; marked: boolean };

/** In the props of a card whose roll was taken back. */
export type TakenBackMark = { takenBack?: true };

/** What a rest gave, saved already; `posted` is false when the channel did not get its message. */
export type RestResult = RestGains & { posted: boolean };

/** What `roll` refuses a push with when the caller's last roll was no failed skill roll. */
export const ROLL_NO_PUSH = worded("ROLL_NO_PUSH", TEXTS.en.server.roll.noPush);
/** Whether a refusal of `roll` is ROLL_NO_PUSH in any language: the whole text, never a part of it. */
export const isNoPush = (text: string | undefined) => isRefusal(text, (t) => worded("ROLL_NO_PUSH", t.server.roll.noPush));
/** What `roll` refuses to take back: any roll but the caller's last one from the sheet, or that one a second time. */
export const ROLL_NOT_LAST = worded("ROLL_NOT_LAST", TEXTS.en.server.roll.notLast);
/** Whether a refusal of `roll` is ROLL_NOT_LAST in any language. */
export const isNotLast = (text: string | undefined) => isRefusal(text, (t) => worded("ROLL_NOT_LAST", t.server.roll.notLast));
/** What `roll` refuses a push with when the character already has the condition; the roll can still be pushed with another one. */
export const ROLL_PUSH_TAKEN = worded("ROLL_PUSH_TAKEN", TEXTS.en.server.roll.pushTaken);

/** The notation's space-separated parts; `extra` only catches a fifth one; `secret` keeps the roll out of the channel. */
export type RollArgs = { term?: string; part2?: string; part3?: string; part4?: string; extra?: string; secret?: boolean };

/** `/check` as typed into its form; the server reads value and mode as text so every mistake gets its own sentence. */
export type CheckArgs = { value?: string; mode?: string; secret?: boolean };

/** Name of the message component that draws a roll's dice. */
export const DICE_ROLL_COMPONENT = "dice-roll";

/** Name of the message component that draws a check's dice and outcome. */
export const CHECK_ROLL_COMPONENT = "check-roll";

export const CHARACTER_SCHEMA_VERSION = 3;
export const MAX_CHARACTERS_PER_USER = 10;
// Host role that owns the server; the SDK does not export it.
export const OWNER_ROLE_ID = 1;

export const ATTRIBUTE_KEYS = ["STR", "CON", "AGL", "INT", "WIL", "CHA"] as const;
export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];

/** Each condition and the attribute it is bound to. */
export const CONDITION_ATTRIBUTE = {
  exhausted: "STR",
  sickly: "CON",
  dazed: "AGL",
  angry: "INT",
  scared: "WIL",
  disheartened: "CHA",
} as const satisfies Record<string, AttributeKey>;
export type ConditionKey = keyof typeof CONDITION_ATTRIBUTE;
/** The other way round: the condition whose bane goes to rolls against the attribute and to skills based on it. */
export const ATTRIBUTE_CONDITION = Object.fromEntries(
  Object.entries(CONDITION_ATTRIBUTE).map(([condition, attribute]) => [attribute, condition]),
) as Record<AttributeKey, ConditionKey>;

export type DamageBonus = "none" | "d4" | "d6";
export type DamageBonusKey = Extract<AttributeKey, "STR" | "AGL">;
export type Pool = { current: number; max: number };
/** Counted while hp.current is 0, up to MAX_DEATH_ROLLS each; the server sets both to 0 with any save above 0 HP. */
export type DeathRolls = { successes: number; failures: number };
export const MAX_DEATH_ROLLS = 3;
export type Skill = {
  name: string;
  attribute: AttributeKey;
  value: number;
  trained: boolean;
  advancement: boolean;
};
export const ABILITY_KINDS = ["innate", "heroic"] as const;
export type AbilityKind = (typeof ABILITY_KINDS)[number];
/** `wpCost` is text as the book gives it: a number, nothing or a word such as "variable". */
export type Ability = { name: string; kind: AbilityKind; wpCost: string };
export type Weapon = {
  name: string;
  grip: "1h" | "2h";
  range: string;
  damage: string;
  durability: number;
  features: string;
};
export type Protection = { name: string; rating: number };
export type GearItem = { name: string; quantity: number };

export type Character = {
  schemaVersion: typeof CHARACTER_SCHEMA_VERSION;
  /** "<ownerUserId>:<uuid>", set by the server */
  id: string;
  /** set by the server from the caller, never from a payload */
  ownerUserId: number;
  name: string;
  kin: string;
  profession: string;
  age: string;
  weakness: string;
  memento: string;
  attributes: Record<AttributeKey, number>;
  conditions: Record<ConditionKey, boolean>;
  hp: Pool;
  deathRolls: DeathRolls;
  wp: Pool;
  movement: number;
  damageBonus: Record<DamageBonusKey, DamageBonus>;
  skills: Skill[];
  abilities: Ability[];
  weapons: Weapon[];
  armor: Protection | null;
  helmet: Protection | null;
  gear: GearItem[];
  coins: { gold: number; silver: number; copper: number };
  notes: string;
};

/** What the server sends to clients: the record plus whether it is its owner's active character. */
export type CharacterView = Character & { active: boolean };

type Editable = Omit<Character, "schemaVersion" | "id" | "ownerUserId">;
export type MergedObjectKey = "hp" | "deathRolls" | "wp" | "attributes" | "conditions" | "damageBonus" | "coins";
/** Objects in MergedObjectKey merge one level deep; every other field is replaced whole. */
export type CharacterPatch = Partial<Omit<Editable, MergedObjectKey>> & {
  [K in MergedObjectKey]?: Partial<Editable[K]>;
};

/** What everyone in the owner's voice channel may see. */
export type PublicCharacterState = {
  characterId: string;
  name: string;
  hp: Pool;
  wp: Pool;
  /** only the active ones, in CONDITION_ATTRIBUTE order */
  conditions: ConditionKey[];
};

export type VoiceStateEntry = { userId: number; state: PublicCharacterState };

export type CharacterPush =
  | { type: "character"; character: Character; active: boolean }
  | { type: "characterDeleted"; characterId: string }
  | { type: "activeCharacter"; userId: number; characterId: string | null }
  | { type: "voiceState"; userId: number; state: PublicCharacterState | null };

/** Whether a refusal of char.update says that the character no longer holds what `expected` named, in any language. */
export const isCharChanged = (text: string | undefined) => isRefusal(text, (t) => worded("CHAR_CHANGED", t.server.characters.changed));

/** What char.listParty rejects a caller without the game master role with. */
export const PARTY_GM_ONLY = TEXTS.en.server.characters.partyGmOnly;
/**
 * Whether a refusal of char.listParty is PARTY_GM_ONLY in any language. The host passes an action's error
 * text through unchanged, so "no access" is told from other load failures by the whole text.
 */
export const isPartyGmOnly = (text: string | undefined) => isRefusal(text, (t) => t.server.characters.partyGmOnly);

/**
 * Whether `text` is the whole refusal in one of the languages: a client may get one in another language
 * than it shows, between a change of the choice and the server reading it.
 */
function isRefusal(text: string | undefined, wording: (t: Texts) => string): boolean {
  return LANGUAGES.some((language) => text === wording(TEXTS[language]));
}
