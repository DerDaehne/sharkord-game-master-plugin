// The plugin's languages and the rule that picks one. Shared by client and server, so this
// folder imports nothing from outside it.
import { de } from "./de";
import { en, type Texts } from "./en";

export type { Texts } from "./en";

export const LANGUAGES = ["en", "de"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Each language's name in that language, so a user finds their own without reading the current one. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: "English", de: "Deutsch" };
/** The language switch's name, the same whatever language is chosen, so a user finds it in each. */
export const LANGUAGE_LABEL = "Language · Sprache";

export const TEXTS: Record<Language, Texts> = { en, de };

/** Checked by membership, never by lookup: the stored value is whatever a client wrote, "__proto__" included. */
export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

/** The stored choice if it is a language; else the first browser language whose primary subtag is one, as the host detects its own; else English. */
export function effectiveLanguage(stored: unknown, browserLanguages: readonly string[]): Language {
  if (isLanguage(stored)) return stored;
  for (const tag of browserLanguages) {
    const primary = tag.split("-")[0];
    if (isLanguage(primary)) return primary;
  }
  return "en";
}

/** A refusal's text: a code or field path stays in front in every language, an empty one leaves the sentence alone. */
export const worded = (prefix: string, sentence: string) => (prefix === "" ? sentence : `${prefix}: ${sentence}`);

/**
 * A refusal of the plugin that its reader gets in their own language: `prefix`, a code or a field path,
 * stays in front, the sentence follows the language. Its message is English until the server words it
 * for the caller, so logs and comparisons inside the server never see a translated text.
 */
export class TextError extends Error {
  constructor(
    readonly prefix: string,
    readonly sentence: (t: Texts) => string,
  ) {
    super(worded(prefix, sentence(en)));
  }

  textIn(language: Language): string {
    return worded(this.prefix, this.sentence(TEXTS[language]));
  }
}

type ParameterCounts<T> = {
  [K in keyof T]: T[K] extends (...args: infer P) => string ? P["length"] : T[K] extends string ? true : ParameterCounts<T[K]>;
};
type Assignable<A extends B, B> = A;
// A German text that takes fewer values than its English one would drop them silently; this fails the type check instead.
type SameParameterCounts = Assignable<ParameterCounts<Texts>, ParameterCounts<typeof de>>;
