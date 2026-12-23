// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { CharacterPatch, CharacterView } from "../contract";
import { errorMessage, splitError, withoutSent, withPatch } from "./character-list";
import { useTexts } from "./language";
import { CharacterSheet } from "./sheet/blocks";
import type { FieldErrors } from "./sheet/fields";
import type { EscapeRef } from "./sheet/card";
import { SheetView } from "./sheet/view";
import { useVoiceSheetOpen, VOICE_SHEET_WIDTH } from "./voice-sheet-open";

// The host's SaveBar (server settings): it floats at the bottom of the scrolled view
// while the sheet is in it. The host's CSS lacks its sticky classes, so those are inline.
const floatingStyle: CSSProperties = {
  position: "sticky",
  bottom: "calc(1rem + env(safe-area-inset-bottom))",
  zIndex: 20,
  pointerEvents: "none",
};
// With less room than this the voice sheet covers nearly the whole page, and the bar stays where it is.
const MIN_SAVE_BAR_WIDTH = 200;
const CARD_CLASS = "rounded-xl border bg-card px-4 py-3 shadow-lg";
const BAR_CLASS = `${CARD_CLASS} mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4`;
// A button's height kept when the first change takes Done away, so the form does not move up while typing.
const controlsStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, minHeight: 36 };
const statusStyle: CSSProperties = { margin: 0, fontSize: 14, fontWeight: 500 };

/** Runs an action and sorts its rejection to the field its prefix names in `draft`, or to the whole form. */
export function useActionErrors(draft: object) {
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const failures = useRef(0);
  const reset = () => {
    setErrors({});
    setFormError(undefined);
  };
  const fail = (message: string) => {
    failures.current++;
    const split = splitError(message, draft as CharacterView);
    setErrors(split.errors);
    setFormError(split.formError);
  };
  const run = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    const before = failures.current;
    try {
      const result = await work();
      // A failure while this one was on its way is another action's, and nobody has read it yet.
      if (failures.current === before) reset();
      return result;
    } catch (error) {
      fail(errorMessage(error));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { run, fail, reset, busy, errors, formError };
}

type PatchEditorProps = {
  character: CharacterView;
  /** rejects with the server's message */
  save: (patch: CharacterPatch) => Promise<unknown>;
  /** shown above the sheet, with the controls that switch between reading and editing placed in it */
  header: (controls: ReactNode) => ReactNode;
  /** the page's scroll container, where the read view's section bar sticks; without it the read view has no bar */
  sectionBar?: RefObject<HTMLElement | null>;
  /** given where a dialog around the editor closes on Escape: an open card takes the key first */
  escape?: EscapeRef;
  /** keeps the save bar out from under the open voice sheet; off where the editor itself lies over that sheet */
  avoidVoiceSheet?: boolean;
};

type Outcome = "saved" | "discarded";

// The sheet reads until "Edit sheet". Edits collect in a patch over the live character, so another
// user's change to a different field shows at once and only the edited fields are sent.
export function PatchEditor({ character, save, header, sectionBar, escape, avoidVoiceSheet = false }: PatchEditorProps) {
  const [pending, setPending] = useState<CharacterPatch>({});
  // A save that answers later reads here what was typed since its click.
  const latestPending = useRef(pending);
  latestPending.current = pending;
  const [failedSaves, setFailedSaves] = useState(0);
  const { editing, outcome, switchTo, sheetRef, editButtonRef } = useEditMode();
  const draft = withPatch(character, pending);
  const { run, reset, busy, errors, formError } = useActionErrors(draft);
  useFocusFirstInvalid(sheetRef, failedSaves);

  const edit = (patch: CharacterPatch) => setPending((current) => withPatch(current, patch));
  const discard = () => {
    setPending({});
    reset();
    switchTo(false, "discarded");
  };
  const savePending = async () => {
    if (busy) return;
    const sent = pending;
    if (!(await run(() => save(sent).then(() => true)))) {
      setFailedSaves((count) => count + 1);
      return;
    }
    // What was typed while the save ran stays a draft, and the form with the focus stays as the user has it.
    setPending((current) => withoutSent(current, sent));
    const nothingLeft = Object.keys(withoutSent(latestPending.current, sent)).length === 0;
    if (nothingLeft) switchTo(false, "saved");
  };
  const unsaved = Object.keys(pending).length > 0;
  const controls = (
    <EditControls editing={editing} unsaved={unsaved} outcome={outcome} editButtonRef={editButtonRef} onEdit={() => switchTo(true)} onDone={() => switchTo(false)} />
  );

  return (
    <>
      {header(controls)}
      {editing ? (
        <div ref={sheetRef}>
          <CharacterSheet character={draft} errors={errors} onChange={edit} />
        </div>
      ) : (
        <SheetView character={character} sectionBar={sectionBar} escape={escape} />
      )}
      {editing && unsaved && <SaveBar avoidVoiceSheet={avoidVoiceSheet} busy={busy} error={formError ?? Object.values(errors)[0]} onDiscard={discard} onSave={savePending} />}
    </>
  );
}

type ControlsProps = {
  editing: boolean;
  unsaved: boolean;
  outcome: Outcome | undefined;
  editButtonRef: RefObject<HTMLButtonElement | null>;
  onEdit: () => void;
  onDone: () => void;
};

// The status keeps its place in both modes, so a screen reader announces the text that arrives with the switch back.
// With changes there is no Done: the save bar decides between keeping and dropping them.
function EditControls({ editing, unsaved, outcome, editButtonRef, onEdit, onDone }: ControlsProps) {
  const t = useTexts().editor;
  return (
    <div style={controlsStyle}>
      {!editing && (
        <Button ref={editButtonRef} variant="outline" onClick={onEdit}>
          <PencilIcon />
          {t.editSheet}
        </Button>
      )}
      {editing && !unsaved && (
        <Button variant="outline" onClick={onDone}>
          {t.done}
        </Button>
      )}
      <p role="status" style={statusStyle}>
        {outcome && t[outcome]}
      </p>
    </div>
  );
}

const PencilIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10.5 2.5l3 3-8 8h-3v-3z" />
    <path d="M9 4l3 3" />
  </svg>
);

/** Reading or editing, and what became of the last edit, said beside "Edit sheet" until the next one. */
function useEditMode() {
  const [editing, setEditing] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  const [switches, setSwitches] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const switchTo = (nextEditing: boolean, result?: Outcome) => {
    setEditing(nextEditing);
    setOutcome(result);
    setSwitches((count) => count + 1);
  };

  // The control that had the focus is gone after a switch, and the one that takes it over exists only
  // once React has drawn it. A normal focus scrolls it into view: the form often ended far below.
  useEffect(() => {
    if (switches === 0) return;
    // in the form, the first field is the name
    if (editing) sheetRef.current?.querySelector("input")?.focus();
    else editButtonRef.current?.focus();
  }, [editing, switches]);
  return { editing, outcome, switchTo, sheetRef, editButtonRef };
}

// The invalid field can be far off; centred, it is not under the bar either.
function useFocusFirstInvalid(sheetRef: RefObject<HTMLDivElement | null>, failedSaves: number) {
  useEffect(() => {
    if (failedSaves === 0) return;
    const invalid = sheetRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    invalid?.scrollIntoView({ block: "center" });
    invalid?.focus({ preventScroll: true });
  }, [sheetRef, failedSaves]);
}

/** How many px of a bar from `left` to `right` the voice sheet covers, or 0 when what is left would be too narrow for the bar. */
export function saveBarInset(left: number, right: number, windowWidth: number): number {
  const sheetLeft = windowWidth - Math.min(VOICE_SHEET_WIDTH, windowWidth);
  const covered = Math.max(0, right - sheetLeft);
  return right - left - covered < MIN_SAVE_BAR_WIDTH ? 0 : covered;
}

/** The right inset that keeps the bar clear of the voice sheet, 0 while that sheet is closed. */
function useVoiceSheetInset(barRef: RefObject<HTMLElement | null>, avoidVoiceSheet: boolean): number {
  const voiceSheetOpen = useVoiceSheetOpen();
  const avoiding = avoidVoiceSheet && voiceSheetOpen;
  const [inset, setInset] = useState(0);
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!avoiding || !bar) return;
    const measure = () => {
      const { left, right } = bar.getBoundingClientRect();
      setInset(saveBarInset(left, right, window.innerWidth));
    };
    measure();
    // The border box keeps its width under the inset; a card that wraps for it grows the bar and reports once more, with the same result.
    const observer = new ResizeObserver(measure);
    observer.observe(bar, { box: "border-box" });
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [barRef, avoiding]);
  return avoiding ? inset : 0;
}

type SaveBarProps = { avoidVoiceSheet: boolean; busy: boolean; error: string | undefined; onDiscard: () => void; onSave: () => void };

function SaveBar({ avoidVoiceSheet, busy, error, onDiscard, onSave }: SaveBarProps) {
  const t = useTexts();
  const barRef = useRef<HTMLDivElement>(null);
  const inset = useVoiceSheetInset(barRef, avoidVoiceSheet);
  return (
    <div ref={barRef} style={{ ...floatingStyle, paddingRight: inset }}>
      <div className={BAR_CLASS} style={{ pointerEvents: "auto" }}>
        <span className="text-sm font-medium">{t.editor.unsaved}</span>
        <span style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <Button variant="outline" onClick={onDiscard}>
            {t.editor.discard}
          </Button>
          {/* aria-disabled, not disabled: a disabled button would drop the focus while saving */}
          <Button aria-disabled={busy || undefined} onClick={onSave}>
            {busy ? t.editor.saving : t.editor.save}
          </Button>
        </span>
        {/* the server's message as it came, behind the client's own prefix */}
        {error && (
          <p role="alert" className="text-sm text-destructive" style={{ flexBasis: "100%" }}>
            {t.common.notSaved(error)}
          </p>
        )}
      </div>
    </div>
  );
}
