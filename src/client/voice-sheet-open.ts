import { useSyncExternalStore } from "react";

/** In px; a narrower window is filled whole. */
export const VOICE_SHEET_WIDTH = 480;

// Whether the voice sheet is open, for the page's save bar to move out from under it.
let open = false;
const listeners = new Set<() => void>();

export function setVoiceSheetOpen(next: boolean) {
  if (next === open) return;
  open = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useVoiceSheetOpen(): boolean {
  return useSyncExternalStore(subscribe, () => open);
}
