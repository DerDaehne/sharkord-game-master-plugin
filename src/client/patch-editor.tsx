// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useState, type CSSProperties, type ReactNode } from "react";
import type { CharacterPatch, CharacterView } from "../contract";
import { errorMessage, splitError, withPatch } from "./character-list";
import { CharacterSheet } from "./sheet/blocks";
import type { FieldErrors } from "./sheet/fields";

const toolbarStyle: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" };
const errorStyle: CSSProperties = { color: "var(--destructive)", margin: 0 };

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

type Run = (work: () => Promise<boolean>) => Promise<boolean | undefined>;
/** What the editor's own buttons get, so their actions share its busy state and error display. */
export type EditorTools = { run: Run; busy: boolean };

type PatchEditorProps = {
  character: CharacterView;
  /** rejects with the server's message */
  save: (patch: CharacterPatch) => Promise<unknown>;
  /** toolbar items before Save */
  lead?: (tools: EditorTools) => ReactNode;
  /** toolbar items after Discard changes */
  trail?: (tools: EditorTools) => ReactNode;
};

// Edits collect in a patch over the live character, so another user's change
// to a different field shows at once and only the edited fields are sent.
export function PatchEditor({ character, save, lead, trail }: PatchEditorProps) {
  const [pending, setPending] = useState<CharacterPatch>({});
  const draft = withPatch(character, pending);
  const { run, reset, busy, errors, formError } = useActionErrors(draft);
  const tools = { run, busy };
  const unsaved = Object.keys(pending).length > 0;
  const discard = () => {
    setPending({});
    reset();
  };
  const savePending = async () => {
    if (await run(() => save(pending).then(() => true))) setPending({});
  };
  return (
    <>
      <div style={toolbarStyle}>
        {lead?.(tools)}
        <Button disabled={!unsaved || busy} onClick={savePending}>
          Save
        </Button>
        <Button variant="outline" disabled={!unsaved || busy} onClick={discard}>
          Discard changes
        </Button>
        {trail?.(tools)}
        {unsaved && <span>Unsaved changes</span>}
      </div>
      {formError && (
        <p role="alert" style={errorStyle}>
          {formError}
        </p>
      )}
      <CharacterSheet character={draft} errors={errors} onChange={(patch) => setPending((current) => withPatch(current, patch))} />
    </>
  );
}
