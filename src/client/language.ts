import { createCallAction, useUserData } from "@sharkord/plugin-sdk/client";
import { useEffect } from "react";
import type { GameMasterContract } from "../contract";
import { effectiveLanguage, isLanguage, TEXTS, type Language, type Texts } from "../texts";
import { errorMessage } from "./character-list";

const callAction = createCallAction<GameMasterContract>();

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

/** Set before the first write goes out and never cleared, so a page load sends it once whatever mounts, remounts or fails; tests clear it. */
export const firstWrite = { sent: false };

/**
 * Once the user's data has loaded without a choice, asks the server to store the browser's language as
 * the choice, so the server answers in the language the user reads. The server keeps a choice it holds:
 * this copy may be stale or a failed load, which looks the same as no data.
 */
export function useFirstLanguageWrite() {
  const { data, loading } = useUserData<GameMasterContract>();
  const unchosen = !loading && !isLanguage(data.language);
  useEffect(() => {
    if (!unchosen || firstWrite.sent) return;
    firstWrite.sent = true;
    const language = effectiveLanguage(undefined, browserLanguages());
    callAction("language.adopt", { language }).catch((error: unknown) => console.warn(`Could not store the language ${language}: ${errorMessage(error)}`));
  }, [unchosen]);
}
