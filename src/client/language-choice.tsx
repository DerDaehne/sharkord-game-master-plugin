import { useId, useState, type CSSProperties } from "react";
import { LANGUAGE_NAMES, LANGUAGES, type Language } from "../texts";
import { errorMessage } from "./character-list";
import { useLanguage } from "./language";
import { INPUT_CLASS, LABEL_CLASS, nativeDarkStyle } from "./sheet/fields";

const lineStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 8 };
const errorStyle: CSSProperties = { color: "var(--destructive)", fontSize: 14, margin: 0 };

/** The user's language for every surface of the plugin; each option is named in its own language. */
export function LanguageChoice() {
  const { language, texts: t, loading, choose } = useLanguage();
  const [pending, setPending] = useState<Language>();
  const [error, setError] = useState<string>();
  const id = useId();
  // A failed save leaves the language as it was, so the select shows it again.
  const pick = async (next: Language) => {
    setPending(next);
    setError(undefined);
    try {
      await choose(next);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(undefined);
    }
  };
  return (
    <div style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={lineStyle}>
        <label htmlFor={id} className={LABEL_CLASS}>
          {t.language.label}
        </label>
        {/* Disabled while the user's data loads: a save then would drop what is not loaded yet. */}
        <select
          id={id}
          value={pending ?? language}
          disabled={loading}
          className={INPUT_CLASS}
          style={{ ...nativeDarkStyle, width: "auto" }}
          onChange={(event) => void pick(event.currentTarget.value as Language)}
        >
          {LANGUAGES.map((code) => (
            <option key={code} value={code} lang={code}>
              {LANGUAGE_NAMES[code]}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role="alert" style={errorStyle}>
          {t.common.notSaved(error)}
        </p>
      )}
    </div>
  );
}
