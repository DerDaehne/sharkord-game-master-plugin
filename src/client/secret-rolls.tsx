// Deep imports, as on the pages: the ui barrel breaks the type check.
import { useNotify, usePush } from "@sharkord/plugin-sdk/client";
import { Button } from "@sharkord/ui/src/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@sharkord/ui/src/components/popover";
import { useState, type CSSProperties } from "react";
import type { GameMasterContract } from "../contract";
import type { Language } from "../texts";
import { useLanguage } from "./language";

export const MAX_SECRET_ROLLS = 20;

type Entry = { id: number; time: string; name: string; text: string; lang: Language };

const listStyle: CSSProperties = { margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 6, fontSize: 14 };
const titleStyle: CSSProperties = { margin: "0 0 8px", fontWeight: 600 };
const mutedStyle: CSSProperties = { margin: "8px 0 0", fontSize: 12, color: "var(--muted-foreground)" };
const timeStyle: CSSProperties = { fontVariantNumeric: "tabular-nums", color: "var(--muted-foreground)" };

const twoDigits = (value: number) => String(value).padStart(2, "0");
const clock = (date: Date) => `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;

let lastId = 0;

/**
 * The secret rolls this session received, in the top bar. Only game masters get them, so
 * everyone else never sees the button; the list lives in memory, a reload empties it.
 */
export function SecretRolls() {
  const notify = useNotify();
  const { language, texts } = useLanguage();
  const t = texts.secret;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [unseen, setUnseen] = useState(0);
  const [open, setOpen] = useState(false);
  usePush<GameMasterContract>((data) => {
    if (data.type !== "secretRoll") return;
    const entry = { id: ++lastId, time: clock(new Date()), name: data.name, text: data.text, lang: data.lang };
    setEntries((list) => [entry, ...list].slice(0, MAX_SECRET_ROLLS));
    if (!open) setUnseen((count) => Math.min(count + 1, MAX_SECRET_ROLLS));
    // Stays silent unless the user switched plugin notifications on; the button does not depend on it.
    // No result: a notification can show over a shared screen and stays in the system's notification centre.
    notify({ title: t.notificationTitle, body: t.notificationBody(data.name) });
  });
  const toggle = (next: boolean) => {
    setOpen(next);
    if (next) setUnseen(0);
  };
  return (
    <>
      {/* Mounted before the first roll arrives, so a screen reader announces that one too; the key
          gives each roll a new text node, so a second roll from the same name is announced again.
          The list is drawn outside the top bar, so it carries the language itself. Each roll is the server's text in
          the server's language, which its own lang names. */}
      <span lang={language} role="status" className="sr-only">
        {entries[0] && <span key={entries[0].id}>{t.announce(entries[0].name)}</span>}
      </span>
      {entries.length > 0 && (
        <Popover open={open} onOpenChange={toggle}>
          <PopoverTrigger asChild>
            <Button lang={language} variant="ghost" size="sm" aria-label={unseen > 0 ? t.unseen(unseen) : t.title}>
              {t.title}
              {unseen > 0 && ` ${unseen}`}
            </Button>
          </PopoverTrigger>
          <PopoverContent lang={language} align="end" aria-label={t.title}>
            <p style={titleStyle}>{t.title}</p>
            <ol style={listStyle}>
              {entries.map(({ id, time, name, text, lang }) => (
                <li key={id}>
                  <span style={timeStyle}>{time}</span> {name}: <span lang={lang}>{text}</span>
                </li>
              ))}
            </ol>
            <p style={mutedStyle}>{t.footer(MAX_SECRET_ROLLS)}</p>
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}
