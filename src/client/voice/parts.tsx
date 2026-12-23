// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { createContext, useContext, useId, type CSSProperties, type ReactNode } from "react";
import { isCharChanged, type CharacterPatch, type CharacterView } from "../../contract";
import type { Texts } from "../../texts";
import { errorMessage } from "../character-list";
import { useTexts } from "../language";
import { cardButton, cardSection, cardTitle, Chevron, type CardKind } from "../sheet/card";

/** The scrolling sheet's own padding, in px. */
export const SHEET_PADDING = 16;
export const lineStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 };
export const mutedStyle: CSSProperties = { color: "var(--muted-foreground)", fontSize: 14, margin: 0 };
export const errorStyle: CSSProperties = { color: "var(--destructive)", fontSize: 14, margin: 0 };
export const lockedStyle: CSSProperties = { opacity: 0.5 };
export const columnStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 6 };
const headingStyle: CSSProperties = { fontSize: 15, fontWeight: 600, margin: 0 };
// As high as the rest of its row, never higher: the rows without a button of their own would grow, and fewer of them would show.
const cardButtonStyle: CSSProperties = { flex: "none", alignSelf: "stretch", width: 36, height: "auto" };

const fieldNames = (t: Texts): { [Field in keyof CharacterPatch]: string } => ({
  hp: t.pools.hp,
  wp: t.pools.wp,
  conditions: t.gm.conditions,
  deathRolls: t.deathRolls.title,
  coins: t.sheet.coins,
  gear: t.voice.tabs.gear,
  notes: t.sheet.notes,
});

/** The server's message with the field it is about ("gear[3].name: …") named as the sheet names it. */
export const inPlayersWords = (message: string, t: Texts) =>
  message.replace(/^(\w+)[\w.[\]]*(?=: )/, (path, field) => fieldNames(t)[field as keyof CharacterPatch] ?? path);

/** A change refused because another one came first says of itself only that: this puts the field it was for before it, for SaveError. */
export function nameRefused(error: unknown, patch: CharacterPatch): never {
  const message = errorMessage(error);
  throw isCharChanged(message) ? new Error(`${Object.keys(patch)[0]}: ${message}`) : error;
}

// The server's message behind the client's own prefix; a change that came first gets a shorter one, as the new values show already.
export function SaveError({ error }: { error: string | undefined }) {
  const t = useTexts();
  if (!error) return null;
  const [, field, refusal] = /^(\w+): (.+)$/s.exec(error) ?? [];
  const message = isCharChanged(refusal) ? t.voice.changedMeanwhile(fieldNames(t)[field as keyof CharacterPatch]!) : inPlayersWords(error, t);
  return (
    <p role="alert" style={errorStyle}>
      {t.common.notSaved(message)}
    </p>
  );
}

export type ActiveProps = {
  character: CharacterView;
  busy: boolean;
  saveError: string | undefined;
  /** one step from the saved value, saved only while the server still holds that; sends nothing while another change is on its way */
  onChange: (patch: CharacterPatch) => void;
  /** a fixed value, so it is sent whatever else is on its way: sending it twice changes nothing, and the server keeps the order; `expected` is what the player saw under it, and only over that it is saved. Resolves to nothing when refused. */
  onSet: (patch: CharacterPatch, expected: CharacterPatch) => Promise<unknown>;
};

/** Keys for the rows of a list, by name and not by place: when an entry goes, the focus on another one stays with that one. */
export function entryKeys(entries: readonly { name: string }[]): string[] {
  const seen = new Map<string, number>();
  return entries.map(({ name }) => {
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    return `${count} ${name}`;
  });
}

export const CardOpener = createContext((_kind: CardKind, _index: number, _name: string) => {});

/** The last part of an entry's row; the row itself rolls. */
export function CardButton({ kind, index, name }: { kind: CardKind; index: number; name: string }) {
  const t = useTexts();
  const openCard = useContext(CardOpener);
  return (
    <Button variant="ghost" size="sm" aria-label={t.card.named(cardTitle(t, kind, name))} style={cardButtonStyle} onClick={() => openCard(kind, index, name)} {...cardButton({ kind, index })}>
      <Chevron direction="right" />
    </Button>
  );
}

type ListSectionProps = { title: string; /** the title is for screen readers only */ titleHidden?: boolean; /** the kinds of card opened from here */ cards: CardKind[]; children: ReactNode };

/** A heading's frame for a list in a tab; the heading takes the focus from a card whose entry went away. */
export function ListSection({ title, titleHidden, cards, children }: ListSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} style={columnStyle} {...cardSection(...cards)}>
      <h2 id={headingId} tabIndex={-1} {...(titleHidden ? { className: "sr-only" } : { style: headingStyle })}>
        {title}
      </h2>
      {children}
    </section>
  );
}
