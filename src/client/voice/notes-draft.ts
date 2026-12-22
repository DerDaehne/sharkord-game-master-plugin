import { useSyncExternalStore } from "react";
import { isCharChanged } from "../../contract";
import { errorMessage } from "../character-list";
import { characterActions, savedCharacter } from "../characters-store";

/** A character's notes as typed and not saved yet. */
export type NotesDraft = {
  text: string;
  /** the saved notes it was written over; it is saved only while they still stand */
  base: string;
  /** why the last save failed: the server's words, or NO_ANSWER */
  error?: string;
  /** what earlier saves sent without success: the server may hold any of it all the same */
  tried?: string[];
  /** another change came first: nothing is saved until the user picks one of the two texts */
  conflict?: true;
};

/** How long the typing rests before it is saved, in ms. */
const PAUSE = 1000;
/** How long a save waits for its answer, in ms; the host itself takes over half a minute to give up a connection gone silent. */
export const PATIENCE = 10_000;
/** The error of a save that nobody answered: it may have reached the server or not. */
export const NO_ANSWER = "NO_ANSWER";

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
  setDraft(characterId, { base: saved, ...drafts.get(characterId), text });
  stopTimer(characterId);
  timers.set(characterId, setTimeout(() => void flushNotes(characterId), PAUSE));
}

/** Saves the draft now; one save at a time, and what is typed during it follows. */
export async function flushNotes(characterId: string): Promise<void> {
  stopTimer(characterId);
  const draft = drafts.get(characterId);
  if (!draft || draft.conflict || saving.has(characterId)) return;
  // Typed back to the start, but the server may hold a text tried since.
  if (draft.text === draft.base && !draft.tried) return setDraft(characterId, undefined);
  saving.add(characterId);
  const failure = await save(characterId, draft);
  saving.delete(characterId);
  // Nothing gives a draft up while it is being saved.
  const { text } = drafts.get(characterId)!;
  if (failure) return setDraft(characterId, { text, base: draft.base, tried: [...(draft.tried ?? []), draft.text], ...failure });
  setDraft(characterId, text === draft.text ? undefined : { text, base: draft.text });
  // With the timer running, the typing has not rested yet.
  if (!timers.has(characterId)) await flushNotes(characterId);
}

async function save(characterId: string, { text, base, tried }: NotesDraft): Promise<Pick<NotesDraft, "error" | "conflict"> | undefined> {
  try {
    await inTime(characterActions.update(characterId, { notes: text }, { notes: base }));
  } catch (error) {
    const message = errorMessage(error);
    if (!isCharChanged(message)) return { error: isAnswer(error) ? message : NO_ANSWER };
    const saved = savedCharacter(characterId)?.notes;
    // Saved after all, by a try whose answer was lost.
    if (saved === text) return undefined;
    // The change that came first is an earlier try of ours.
    if (saved !== undefined && tried?.includes(saved)) return save(characterId, { text, base: saved });
    return { conflict: true };
  }
}

/** Rejects once PATIENCE is over; what `answer` brings later is no longer about the draft. */
function inTime(answer: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout>;
  const silence = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(NO_ANSWER)), PATIENCE)));
  return Promise.race([answer, silence]).finally(() => clearTimeout(timer));
}

/** Whether the server itself refused: only its errors carry `data`, a lost connection's do not. */
const isAnswer = (error: unknown) => Boolean((error as { data?: unknown }).data);

/** After a failed save, or in a conflict with the notes `over` which it then replaces. */
export function saveNotesAgain(characterId: string, over?: string) {
  const { text, base, tried } = drafts.get(characterId)!;
  setDraft(characterId, { text, base: over ?? base, tried });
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
