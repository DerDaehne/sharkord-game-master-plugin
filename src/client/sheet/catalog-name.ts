// A sheet row named from a catalog: the names to suggest while typing, and the values that follow the name.
import { normalizeName, type Localized } from "../../content";
import { LANGUAGES, type Language } from "../../texts";

type Named = { name: Localized };
type Find<Entry> = (name: string) => Entry | undefined;

/** The entries a kind of row can be named after, and the lookup that knows their names in every language. */
export type Catalog<Entry extends Named> = { entries: readonly Entry[]; find: Find<Entry> };

/**
 * The catalog names to offer for the row at `index`, in the reader's language and without those other rows hold.
 * Only when none of them fits what the row's name says so far are they the other language's names.
 */
export function suggestedNames<Entry extends Named>(
  { entries, find }: Catalog<Entry>,
  rows: readonly { name: string }[],
  index: number,
  language: Language,
): string[] {
  const taken = new Set(rows.toSpliced(index, 1).map(({ name }) => find(name)));
  const free = entries.filter((entry) => !taken.has(entry));
  const namesIn = (of: Language) => free.map(({ name }) => name[of]).sort((a, b) => a.localeCompare(b, of));
  const own = namesIn(language);
  const typed = rows[index]!.name;
  if (own.some((name) => holdsWords(name, typed))) return own;
  return LANGUAGES.filter((other) => other !== language).flatMap(namesIn);
}

/** Whether a name holds every typed word, in any case, as Chromium filters a datalist. */
function holdsWords(name: string, typed: string): boolean {
  const words = typed.toLowerCase().split(/\s+/);
  return words.every((word) => name.toLowerCase().includes(word));
}

/** How one value of a row follows its name. */
export type Following<Entry, Value> = {
  find: Find<Entry>;
  /** the value an entry gives, first as it is written now, then any other way it may be stored */
  valuesOf: (entry: Entry) => readonly [Value, ...Value[]];
  /** what a new row starts with */
  initial: Value;
};

/** The value after a change of name: it follows the catalog until the player sets another one. */
export function followName<Entry, Value>(following: Following<Entry, Value>, oldName: string, newName: string, value: Value): Value {
  const { find, valuesOf, initial } = following;
  const before = find(oldName);
  const after = find(newName);
  const onlyExtended = normalizeName(newName).startsWith(normalizeName(oldName));
  if (before && !after && onlyExtended) return value;
  const untouched = before ? valuesOf(before).includes(value) : value === initial;
  if (!untouched) return value;
  return after ? valuesOf(after)[0] : initial;
}
