import { useEffect, useRef, useState, type CSSProperties } from "react";
import { LANGUAGE_LABEL, LANGUAGE_NAMES, LANGUAGES, type Language } from "../texts";
import { errorMessage } from "./character-list";
import { useLanguage } from "./language";
import { SegmentedChoice, type SegmentOption } from "./sheet/controls";

// Last in the wrapping row and as wide as it, on a line of its own; the zero width keeps a long message from widening the row.
const errorStyle: CSSProperties = { order: 1, width: 0, minWidth: "100%", color: "var(--destructive)", fontSize: 14, margin: 0 };

const OPTIONS: SegmentOption<Language>[] = [...LANGUAGES]
  .sort()
  .map((code) => ({ value: code, label: code.toUpperCase(), ariaLabel: LANGUAGE_NAMES[code], lang: code }));

/** The user's language for every surface of the plugin; sits in a wrapping flex row, where the reason of a failed save takes the line below. */
export function LanguageSwitch() {
  const { language, texts: t, loading, choose } = useLanguage();
  const [pending, setPending] = useState<Language>();
  const [error, setError] = useState<string>();
  const choices = useRef(0);
  const shown = pending ?? language;
  // A save made elsewhere went through, so the failed one here is settled too.
  useEffect(() => setError(undefined), [language]);
  // A failed save leaves the language as it was, so the switch shows it again.
  const pick = async (next: Language) => {
    setError(undefined);
    if (next === shown) return;
    setPending(next);
    const choice = ++choices.current;
    try {
      await choose(next);
      setError(undefined);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      // An earlier choice's answer leaves the latest one shown, also where both are the same language.
      if (choice === choices.current) setPending(undefined);
    }
  };
  return (
    <>
      {/* Disabled while the user's data loads: a save then would drop what is not loaded yet. */}
      <SegmentedChoice label={LANGUAGE_LABEL} options={OPTIONS} value={shown} disabled={loading} onChange={(next) => void pick(next)} />
      {error && (
        <p role="alert" style={errorStyle}>
          {t.common.notSaved(error)}
        </p>
      )}
    </>
  );
}
