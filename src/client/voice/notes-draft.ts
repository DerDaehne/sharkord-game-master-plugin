import { useSyncExternalStore } from "react";
import { isCharChanged } from "../../contract";
import { errorMessage } from "../character-list";
import { characterActions, savedCharacter } from "../characters-store";

/** A character's notes as typed and not saved yet. */
export type NotesDraft = {
  text: string;
  /** the saved notes it was written over; it is saved only while they still stand */
  base: string;
  /** why the last save failed */
  error?: string;
  /** another change came first: nothing is saved until the user picks one of the two texts */
  conflict?: true;
};

/** How long the typing rests before it is saved, in ms. */
const PAUSE = 1000;

// Outside any component: a draft lives on while its tab, the sheet or the voice channel is closed or another character is active.
const drafts = new Map<string, NotesDraft>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const saving = new Set<string>();
const listeners = new Set<() => void>();

function setDraft(characterId: string, draft: NotesDraft | undefined) {
  if (draft) drafts.set(characterId, draft);
  else drafts.delete(characterId);
  listeners.forEach((listener) => listener());
}

function stopTimer(characterId: string) {
  clearTimeout(timers.get(characterId));
  timers.delete(characterId);
}

/** Keeps what was typed and saves it once the typing rests; `saved` are the notes it is typed over. */
export function typeNotes(characterId: string, text: string, saved: string) {
  const draft = drafts.get(characterId);
  setDraft(characterId, { ...(draft ?? { base: saved }), text });
  stopTimer(characterId);
  if (!draft?.conflict) timers.set(characterId, setTimeout(() => void flushNotes(characterId), PAUSE));
}

/** Saves the draft now; one save at a time, and what is typed during it follows. */
export async function flushNotes(characterId: string): Promise<void> {
  stopTimer(characterId);
  const draft = drafts.get(characterId);
  if (!draft || draft.conflict || saving.has(characterId)) return;
  if (draft.text === draft.base) return setDraft(characterId, undefined);
  saving.add(characterId);
  const failure = await save(characterId, draft);
  saving.delete(characterId);
  const text = drafts.get(characterId)?.text;
  // Given up meanwhile.
  if (text === undefined) return;
  if (failure) return setDraft(characterId, { text, base: draft.base, ...failure });
  setDraft(characterId, text === draft.text ? undefined : { text, base: draft.text });
  // With the timer running, the typing has not rested yet.
  if (!timers.has(characterId)) await flushNotes(characterId);
}

async function save(characterId: string, { text, base }: NotesDraft): Promise<Pick<NotesDraft, "error" | "conflict"> | undefined> {
  try {
    await characterActions.update(characterId, { notes: text }, { notes: base });
  } catch (error) {
    // Saved after all, by a try whose answer was lost.
    if (savedCharacter(characterId)?.notes === text) return undefined;
    const message = errorMessage(error);
    return isCharChanged(message) ? { conflict: true } : { error: message };
  }
}

/** After a failed save, or in a conflict with the notes `over` which it then replaces. */
export function saveNotesAgain(characterId: string, over?: string) {
  const { text, base } = drafts.get(characterId)!;
  setDraft(characterId, { text, base: over ?? base });
  return flushNotes(characterId);
}

/** Gives the typed text up for the saved one. */
export function dropNotes(characterId: string) {
  stopTimer(characterId);
  setDraft(characterId, undefined);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useNotesDraft(characterId: string | undefined): NotesDraft | undefined {
  return useSyncExternalStore(subscribe, () => (characterId === undefined ? undefined : drafts.get(characterId)));
}
