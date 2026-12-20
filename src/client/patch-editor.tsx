// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { CharacterPatch, CharacterView } from "../contract";
import { errorMessage, splitError, withPatch } from "./character-list";
import { useTexts } from "./language";
import { CharacterSheet } from "./sheet/blocks";
import type { FieldErrors } from "./sheet/fields";

// The host's SaveBar (server settings): it floats at the bottom of the scrolled view
// while the sheet is in it. The host's CSS lacks its sticky classes, so those are inline.
const floatingStyle: CSSProperties = {
  position: "sticky",
  bottom: "calc(1rem + env(safe-area-inset-bottom))",
  zIndex: 20,
  pointerEvents: "none",
};
const CARD_CLASS = "rounded-xl border bg-card px-4 py-3 shadow-lg";
const BAR_CLASS = `${CARD_CLASS} mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4`;
const OUTCOME_CLASS = `${CARD_CLASS} mx-auto w-fit text-sm font-medium`;

/** Runs an action and sorts its rejection to the field its prefix names in `draft`, or to the whole form. */
export function useActionErrors(draft: object) {
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const reset = () => {
    setErrors({});
    setFormError(undefined);
  };
  const run = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    try {
      const result = await work();
      reset();
      return result;
    } catch (error) {
      const message = errorMessage(error);
      const split = splitError(message, draft as CharacterView);
      setErrors(split.errors);
      setFormError(split.formError);
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { run, reset, busy, errors, formError };
}

type PatchEditorProps = {
  character: CharacterView;
  /** rejects with the server's message */
  save: (patch: CharacterPatch) => Promise<unknown>;
  /** shown above the sheet */
  header?: ReactNode;
};

// Edits collect in a patch over the live character, so another user's change
// to a different field shows at once and only the edited fields are sent.
export function PatchEditor({ character, save, header }: PatchEditorProps) {
  const [pending, setPending] = useState<CharacterPatch>({});
  /** what became of the last changes, shown where the bar was */
  const [outcome, setOutcome] = useState<"saved" | "discarded">();
  const t = useTexts().editor;
  const [failedSaves, setFailedSaves] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const draft = withPatch(character, pending);
  const { run, reset, busy, errors, formError } = useActionErrors(draft);
  useFocusFirstInvalid(sheetRef, failedSaves);

  const edit = (patch: CharacterPatch) => {
    setPending((current) => withPatch(current, patch));
    setOutcome(undefined);
  };
  const discard = () => {
    setPending({});
    reset();
    setOutcome("discarded");
  };
  const savePending = async () => {
    if (busy) return;
    if (await run(() => save(pending).then(() => true))) {
      setPending({});
      setOutcome("saved");
    } else {
      setFailedSaves((count) => count + 1);
    }
  };
  const unsaved = Object.keys(pending).length > 0;

  return (
    <>
      {header}
      <div ref={sheetRef}>
        <CharacterSheet character={draft} errors={errors} onChange={edit} />
      </div>
      {unsaved && <SaveBar busy={busy} error={formError ?? Object.values(errors)[0]} onDiscard={discard} onSave={savePending} />}
      {!unsaved && outcome && <Outcome text={t[outcome]} onGone={() => setOutcome(undefined)} />}
    </>
  );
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

type SaveBarProps = { busy: boolean; error: string | undefined; onDiscard: () => void; onSave: () => void };

function SaveBar({ busy, error, onDiscard, onSave }: SaveBarProps) {
  const t = useTexts();
  return (
    <div style={floatingStyle}>
      <div className={BAR_CLASS} style={{ pointerEvents: "auto" }}>
        <span className="text-sm font-medium">{t.editor.unsaved}</span>
        <span style={{ display: "flex", gap: 8 }}>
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

// The bar and its buttons are gone after Save or Discard; the focus moves to
// what replaced them, which leaves once the focus does.
function Outcome({ text, onGone }: { text: string; onGone: () => void }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, [text]);
  return (
    <div style={floatingStyle}>
      <p ref={ref} role="status" tabIndex={-1} className={OUTCOME_CLASS} style={{ pointerEvents: "auto" }} onBlur={onGone}>
        {text}
      </p>
    </div>
  );
}
