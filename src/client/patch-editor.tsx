// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { CharacterPatch, CharacterView } from "../contract";
import { errorMessage, splitError, withPatch } from "./character-list";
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
  const [outcome, setOutcome] = useState<"Saved" | "Changes discarded">();
  const [failedSaves, setFailedSaves] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const outcomeRef = useRef<HTMLParagraphElement>(null);
  const draft = withPatch(character, pending);
  const { run, reset, busy, errors, formError } = useActionErrors(draft);
  const unsaved = Object.keys(pending).length > 0;

  // The invalid field can be far off; centred, it is not under the bar either.
  useEffect(() => {
    if (failedSaves === 0) return;
    const invalid = sheetRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    invalid?.scrollIntoView({ block: "center" });
    invalid?.focus({ preventScroll: true });
  }, [failedSaves]);
  // The bar and its buttons are gone after Save or Discard; the focus moves to
  // what replaced them, which leaves once the focus does.
  useEffect(() => {
    if (outcome) outcomeRef.current?.focus({ preventScroll: true });
  }, [outcome]);

  const edit = (patch: CharacterPatch) => {
    setPending((current) => withPatch(current, patch));
    setOutcome(undefined);
  };
  const discard = () => {
    setPending({});
    reset();
    setOutcome("Changes discarded");
  };
  const savePending = async () => {
    if (busy) return;
    if (await run(() => save(pending).then(() => true))) {
      setPending({});
      setOutcome("Saved");
    } else {
      setFailedSaves((count) => count + 1);
    }
  };
  const saveError = formError ?? Object.values(errors)[0];

  return (
    <>
      {header}
      <div ref={sheetRef}>
        <CharacterSheet character={draft} errors={errors} onChange={edit} />
      </div>
      {unsaved && (
        <div style={floatingStyle}>
          <div className={BAR_CLASS} style={{ pointerEvents: "auto" }}>
            <span className="text-sm font-medium">You have unsaved changes</span>
            <span style={{ display: "flex", gap: 8 }}>
              <Button variant="outline" onClick={discard}>
                Discard
              </Button>
              {/* aria-disabled, not disabled: a disabled button would drop the focus while saving */}
              <Button aria-disabled={busy || undefined} onClick={savePending}>
                {busy ? "Saving…" : "Save"}
              </Button>
            </span>
            {saveError && (
              <p role="alert" className="text-sm text-destructive" style={{ flexBasis: "100%" }}>
                Not saved: {saveError}
              </p>
            )}
          </div>
        </div>
      )}
      {!unsaved && outcome && (
        <div style={floatingStyle}>
          <p
            ref={outcomeRef}
            role="status"
            tabIndex={-1}
            className={OUTCOME_CLASS}
            style={{ pointerEvents: "auto" }}
            onBlur={() => setOutcome(undefined)}
          >
            {outcome}
          </p>
        </div>
      )}
    </>
  );
}
