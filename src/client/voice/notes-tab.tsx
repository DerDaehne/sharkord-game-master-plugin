// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useEffect, useId, useRef, type ChangeEvent, type CSSProperties } from "react";
import type { CharacterView } from "../../contract";
import { useTexts } from "../language";
import { orDash } from "../sheet/card";
import { TEXTAREA_CLASS } from "../sheet/fields";
import { dropNotes, flushNotes, NO_ANSWER, saveNotesAgain, typeNotes, useNotesDraft, type NotesDraft } from "./notes-draft";
import { columnStyle, errorStyle, inPlayersWords, lineStyle, mutedStyle } from "./parts";
import type { TabProps } from "./tabs";

const MAX_NOTES = 4000;
const COUNT_FROM = 3800;
// The server refuses these; a pasted tab is the usual one.
const CONTROL_CHARACTERS_BUT_NEWLINE = /[\u0000-\u0009\u000b-\u001f]/g;

const tabStyle: CSSProperties = { ...columnStyle, flexGrow: 1 };
const factsStyle: CSSProperties = { display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: "2px 12px", margin: 0, fontSize: 14, overflowWrap: "anywhere" };
// Takes the rest of the sheet's height, and never less than its eight rows.
const fieldStyle: CSSProperties = { flex: "1 0 auto", resize: "none" };
// As high as its button, so one that comes moves nothing.
const statusStyle: CSSProperties = { ...lineStyle, minHeight: 32 };
const countStyle: CSSProperties = { ...mutedStyle, marginLeft: "auto", fontVariantNumeric: "tabular-nums" };
const otherStyle: CSSProperties = { margin: 0, padding: "8px 12px", fontSize: 14, maxHeight: "10rem", overflowY: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere" };

/** Notes to write into straight away; they save themselves. */
export function NotesTab({ character }: TabProps) {
  const t = useTexts();
  const headingId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const { id, notes } = character;
  const draft = useNotesDraft(id);
  const text = draft?.text ?? notes;
  // The tab goes with a change of tab, the closed sheet, the left channel and another character.
  useEffect(() => () => void flushNotes(id), [id]);
  // Changed in the field itself and one for one, so the cursor stays where it is.
  const onChange = ({ currentTarget }: ChangeEvent<HTMLTextAreaElement>) => {
    const { value, selectionStart, selectionEnd } = currentTarget;
    const clean = value.toWellFormed().replace(CONTROL_CHARACTERS_BUT_NEWLINE, " ");
    if (clean !== value) {
      currentTarget.value = clean;
      currentTarget.setSelectionRange(selectionStart, selectionEnd);
    }
    typeNotes(id, clean, notes);
  };
  // Its button goes with the choice.
  const choose = (choice: () => unknown) => {
    field.current!.focus();
    void choice();
  };
  return (
    <section aria-labelledby={headingId} style={tabStyle}>
      <h2 id={headingId} className="sr-only">
        {t.sheet.notes}
      </h2>
      <Facts character={character} />
      <textarea
        ref={field}
        aria-labelledby={headingId}
        value={text}
        maxLength={MAX_NOTES}
        rows={8}
        className={TEXTAREA_CLASS}
        style={fieldStyle}
        onChange={onChange}
        onBlur={() => void flushNotes(id)}
      />
      <div style={statusStyle}>
        <Status draft={draft} onRetry={() => choose(() => saveNotesAgain(id))} />
        {text.length >= COUNT_FROM && (
          <span style={countStyle}>
            {text.length} / {MAX_NOTES}
          </span>
        )}
      </div>
      {draft?.conflict && <Conflict other={notes} onMine={() => choose(() => saveNotesAgain(id, notes))} onOther={() => choose(() => dropNotes(id))} />}
    </section>
  );
}

/** What else the sheet says about the character, to read; nothing where it is empty. */
function Facts({ character }: { character: CharacterView }) {
  const t = useTexts().sheet;
  const facts = (["weakness", "memento"] as const).filter((key) => character[key].trim() !== "");
  if (facts.length === 0) return null;
  return (
    <dl style={factsStyle}>
      {facts.map((key) => (
        <div key={key} style={{ display: "contents" }}>
          <dt className="text-muted-foreground">{t[key]}</dt>
          <dd style={{ margin: 0 }}>{character[key]}</dd>
        </div>
      ))}
    </dl>
  );
}

// Only what needs the user speaks up; the rest would be read out at every pause.
function Status({ draft, onRetry }: { draft: NotesDraft | undefined; onRetry: () => void }) {
  const t = useTexts();
  if (draft?.conflict) {
    return (
      <p role="alert" style={errorStyle}>
        {t.voice.notesConflict}
      </p>
    );
  }
  if (draft?.error === undefined) return <p style={mutedStyle}>{draft ? t.voice.notesSaving : t.voice.notesSaved}</p>;
  return (
    <>
      <p role="alert" style={errorStyle}>
        {t.common.notSaved(draft.error === NO_ANSWER ? t.voice.noAnswer : inPlayersWords(draft.error, t))}
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t.voice.saveAgain}
      </Button>
    </>
  );
}

function Conflict({ other, onMine, onOther }: { other: string; onMine: () => void; onOther: () => void }) {
  const t = useTexts().voice;
  const labelId = useId();
  return (
    <>
      <p id={labelId} style={mutedStyle}>
        {t.otherNotes}
      </p>
      {/* In the tab order, as it may scroll. */}
      <div role="group" aria-labelledby={labelId} tabIndex={0} className="rounded-md border" style={otherStyle}>
        {orDash(other)}
      </div>
      <div style={lineStyle}>
        <Button size="sm" onClick={onMine}>
          {t.saveMine}
        </Button>
        <Button variant="outline" size="sm" onClick={onOther}>
          {t.takeOther}
        </Button>
      </div>
    </>
  );
}
