import { useUserData } from "@sharkord/plugin-sdk/client";
import type { GameMasterContract } from "../contract";
import { effectiveLanguage, TEXTS, type Language, type Texts } from "../texts";

// The host has no German and gives plugins no language, so the plugin keeps its own choice per user.
const browserLanguages = (): readonly string[] => navigator.languages ?? [navigator.language];

/**
 * The language every surface of the plugin shows and a way to store a new choice. The host keeps
 * one copy of the user's data for all components, so a choice reaches every mounted one at once.
 */
export function useLanguage() {
  const { data, loading, save } = useUserData<GameMasterContract>();
  // While the user's data loads, the browser's language holds.
  const language = effectiveLanguage(loading ? undefined : data.language, browserLanguages());
  // save replaces the whole object, so the rest of the user's data goes along.
  const choose = (next: Language) => save({ ...data, language: next });
  return { language, texts: TEXTS[language], loading, choose };
}

export const useTexts = (): Texts => useLanguage().texts;
