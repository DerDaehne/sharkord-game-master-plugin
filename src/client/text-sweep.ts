// Test helpers that find English dictionary texts left on a surface drawn in German.
import { HELP_LINES } from "../help-text";
import { de } from "../texts/de";
import { en } from "../texts/en";
import { HOTKEY_LABELS } from "./sdk-mock";

/** Texts that are the same word in both languages; every other German text must differ from its English one. */
export const SAME_IN_BOTH = ["WP", "INT", "WIL", "CHA", "Gold", "Name", "Initiative", "Optional"];

/** Texts of the host that the plugin passes through untranslated: the host has no German. */
export const HOST_TEXTS = Object.values(HOTKEY_LABELS);

/** German texts holding a German word that is spelt like an English piece, each with that piece. */
const GERMAN_HOMOGRAPHS: { piece: string; in: string }[] = [
  { piece: "Attribute", in: de.sheet.attributesAndConditions },
  // "der Rest", what is left
  ...[de.page.firstCharacterIntro, ...HELP_LINES.de].filter((text) => text.includes(" den Rest")).map((text) => ({ piece: "Rest", in: text })),
];

/** Stands for each value a text with values is called with, so a text's own words can be told from them. */
export const VALUE = "\u0000";

/** Every text by its path ("sheet.skill"); a function's is the text it makes with VALUE for each of its values. */
export function flatTexts(texts: object, prefix = ""): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [key, entry] of Object.entries(texts)) {
    const path = `${prefix}${key}`;
    if (typeof entry === "function") flat[path] = entry(...Array.from({ length: entry.length }, () => VALUE));
    else if (typeof entry === "string") flat[path] = entry;
    else Object.assign(flat, flatTexts(entry, `${path}.`));
  }
  return flat;
}

// The server's texts reach a surface only as the server sent them, in the caller's language; the server's tests check those.
const { server: _server, ...clientTexts } = en;

/** A die as notation is typed in either language ("2d6+1"); only the sheet writes a German one ("W6"). */
const isNotation = (piece: string) => /^d\d+$/.test(piece);

/** The English client texts' own words: a text with values in its pieces between them, each holding a letter. */
const ENGLISH_PIECES = [
  ...new Set(
    Object.values(flatTexts(clientTexts))
      .flatMap((text) => text.split(VALUE).map((piece) => piece.trim()))
      .filter((piece) => /[A-Za-z]/.test(piece) && !SAME_IN_BOTH.includes(piece) && !isNotation(piece)),
  ),
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Each text a user meets in the tree: every text node on its own, and every name, tooltip and placeholder. */
export function shownTexts(root: Node): string[] {
  if (root.nodeType === Node.TEXT_NODE) return [root.nodeValue ?? ""];
  if (root.nodeName === "STYLE") return [];
  const own =
    root instanceof Element ? ["aria-label", "title", "placeholder"].flatMap((name) => root.getAttribute(name) ?? []) : [];
  return [...own, ...Array.from(root.childNodes).flatMap(shownTexts)];
}

const isHomograph = (piece: string, text: string) => GERMAN_HOMOGRAPHS.some((homograph) => homograph.piece === piece && homograph.in === text);

/** The English pieces found as whole words in the texts, host texts and German homographs left out; empty when none is left. */
export function englishIn(texts: string[]): { piece: string; in: string }[] {
  const found: { piece: string; in: string }[] = [];
  for (const text of texts.filter((candidate) => !HOST_TEXTS.includes(candidate))) {
    for (const piece of ENGLISH_PIECES) {
      const whole = new RegExp(`(?<![A-Za-z])${escape(piece)}(?![A-Za-z])`);
      if (whole.test(text) && !isHomograph(piece, text)) found.push({ piece, in: text });
    }
  }
  return found;
}
