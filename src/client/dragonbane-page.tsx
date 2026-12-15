// Deep imports: the barrel makes tsc check every ui file, and two of them use
// the ui package's own "@/" path alias, which our tsconfig does not know.
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@sharkord/ui/src/components/alert-dialog";
import { Button } from "@sharkord/ui/src/components/button";
import { Input } from "@sharkord/ui/src/components/input";
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import type { CharacterPatch, CharacterView } from "../contract";
import { errorMessage, splitError, withPatch } from "./character-list";
import { characterActions, useCharacters } from "./characters-store";
import { CharacterSheet } from "./sheet/blocks";
import type { FieldErrors } from "./sheet/fields";

const pageStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "240px minmax(0, 1fr)",
  gap: 16,
  padding: 16,
  height: "100%",
  overflowY: "auto",
  color: "var(--foreground)",
};
const columnStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 12 };
const toolbarStyle: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" };
const errorStyle: CSSProperties = { color: "var(--destructive)", margin: 0 };
export const ACTIVE_MARK = "★";

export function DragonbanePage() {
  const { status, characters, error } = useCharacters();
  const [selectedId, setSelectedId] = useState<string>();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const fallback = characters.find((character) => character.active) ?? characters[0];
  const selected = selectedId === undefined ? fallback : characters.find((character) => character.id === selectedId);

  // Pin what is shown, so a deletion elsewhere is reported instead of silently showing another character.
  useEffect(() => {
    if (selectedId === undefined && selected) setSelectedId(selected.id);
  }, [selectedId, selected]);

  return (
    <div style={pageStyle}>
      <div style={columnStyle}>
        <h1 ref={headingRef} tabIndex={-1} style={{ fontSize: 20, fontWeight: 600, margin: 0 }}>
          Dragonbane
        </h1>
        {status === "loading" && <p>Loading your characters…</p>}
        {status === "failed" && <p style={errorStyle}>Could not load your characters: {error}</p>}
        <CharacterList characters={characters} selectedId={selected?.id} onSelect={setSelectedId} />
        <NewCharacterForm onCreated={setSelectedId} />
      </div>
      <div style={columnStyle}>
        {selected ? (
          <CharacterEditor key={selected.id} character={selected} 
            onDeleted={() => {
              setSelectedId(undefined);
              headingRef.current?.focus();
            }}
          />
        ) : (
          <EmptyState deleted={status === "ready" && selectedId !== undefined} />
        )}
      </div>
    </div>
  );
}

function EmptyState({ deleted }: { deleted: boolean }) {
  if (!deleted) return <p>No character yet. Create one with a name to start its sheet.</p>;
  return (
    <p role="status" style={{ fontWeight: 600 }}>
      Character deleted. It no longer exists; pick another one from the list.
    </p>
  );
}

type ListProps = { characters: CharacterView[]; selectedId: string | undefined; onSelect: (id: string) => void };

function CharacterList({ characters, selectedId, onSelect }: ListProps) {
  if (characters.length === 0) return null;
  return (
    <nav aria-label="Your characters">
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        {characters.map((character) => (
          <li key={character.id}>
            <Button
              variant={character.id === selectedId ? "secondary" : "ghost"}
              aria-current={character.id === selectedId ? "true" : undefined}
              style={{ width: "100%", justifyContent: "flex-start" }}
              onClick={() => onSelect(character.id)}
            >
              {character.name}
              {character.active && ` ${ACTIVE_MARK} active`}
            </Button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function NewCharacterForm({ onCreated }: { onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const { run, busy, errors, formError } = useActionErrors({ name });
  const id = useId();
  const create = async () => {
    const created = await run(() => characterActions.create(name));
    if (!created) return;
    setName("");
    onCreated(created.id);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create();
  };
  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label htmlFor={id}>New character's name</label>
      {/* the ui Input swallows Enter and reports it through onEnter instead */}
      <Input
        id={id}
        value={name}
        maxLength={60}
        onEnter={create}
        aria-invalid={errors.name ? true : undefined}
        aria-describedby={errors.name ? `${id}-error` : undefined}
        onChange={(event) => setName(event.currentTarget.value)}
      />
      {errors.name && (
        <p id={`${id}-error`} style={errorStyle}>
          {errors.name}
        </p>
      )}
      {formError && <p style={errorStyle}>{formError}</p>}
      <Button type="submit" disabled={busy}>
        Create character
      </Button>
    </form>
  );
}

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

function CharacterEditor({ character, onDeleted }: { character: CharacterView; onDeleted: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const remove = async ({ run }: EditorTools) => {
    if (await run(() => characterActions.remove(character.id).then(() => true))) onDeleted();
  };
  return (
    <PatchEditor
      character={character}
      save={(patch) => characterActions.update(character.id, patch)}
      lead={({ run, busy }) => (
        <>
          <h2 ref={headingRef} tabIndex={-1} style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>
            {character.name}
          </h2>
          <ActiveMarker character={character} busy={busy} run={run} onActivated={() => headingRef.current?.focus()} />
        </>
      )}
      trail={(tools) => <DeleteButton character={character} onConfirm={() => remove(tools)} />}
    />
  );
}

type ActiveMarkerProps = {
  character: CharacterView;
  busy: boolean;
  run: Run;
  onActivated: () => void;
};

// The button is replaced by text once the character is active, so the focus moves on to the heading.
function ActiveMarker({ character, busy, run, onActivated }: ActiveMarkerProps) {
  if (character.active) return <span>{ACTIVE_MARK} Active character</span>;
  const activate = async () => {
    if (await run(() => characterActions.setActive(character.id).then(() => true))) onActivated();
  };
  return (
    <Button variant="outline" disabled={busy} onClick={activate}>
      Set as active
    </Button>
  );
}

function DeleteButton({ character, onConfirm }: { character: CharacterView; onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">Delete</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {character.name}?</AlertDialogTitle>
          <AlertDialogDescription>The character and its whole sheet are gone for good.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
