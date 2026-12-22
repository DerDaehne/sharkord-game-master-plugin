import { ChannelType } from "@sharkord/plugin-sdk";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { CharacterView } from "../../contract";
import { installSdkMock, installUiMock, sdk, ui } from "../sdk-mock";

// Test helpers for a tab of the voice sheet: the real sheet on a stand-in SDK and plain-element ui components.
installSdkMock();
installUiMock();

const { createRoot } = await import("react-dom/client");
const { VoiceSheet } = await import("../voice-sheet");

let root: Root | undefined;

export const click = (target: HTMLElement | undefined) => act(async () => target!.click());
/** a click with the focus it brings */
export const press = (target: HTMLElement | undefined) => {
  target!.focus();
  return click(target);
};

export const toggleSheet = () => click(document.querySelector<HTMLElement>('button[aria-label="Character sheet"]') ?? undefined);

/** Draws the voice button afresh, as a reload does, and opens the sheet over these characters. */
export async function openSheet(characters: CharacterView[]) {
  closeStage();
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<VoiceSheet />));
  await act(async () => sdk.resolveList(characters));
  await toggleSheet();
}

export function closeStage() {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
}

/** a user in voice with a text channel open and nothing stored on the device */
export function resetStage() {
  localStorage.clear();
  sdk.ownUserId = 7;
  sdk.calls = [];
  sdk.payloads = [];
  sdk.answers = {};
  sdk.selectedChannelId = 1;
  sdk.channels = [{ id: 1, name: "General", type: ChannelType.TEXT }];
}

export const sheet = () => document.querySelector<HTMLElement>("[data-sheet]") ?? undefined;
export const named = (name: string) => sheet()?.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`) ?? undefined;
export const tabs = () => Array.from(sheet()?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
export const tab = (name: string) => tabs().find((candidate) => candidate.textContent === name);
export const chosenTab = () => tabs().find((candidate) => candidate.getAttribute("aria-selected") === "true")?.textContent;
export const panel = () => sheet()?.querySelector<HTMLElement>('[role="tabpanel"]') ?? undefined;
export const card = () => sheet()?.querySelector<HTMLElement>('[role="region"]') ?? undefined;
export const back = () => Array.from(card()?.querySelectorAll("button") ?? []).find((button) => button.textContent === "Back");
export const focusedName = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;

/** Escape as Radix hands it to the sheet before closing it; says whether the sheet stays open */
export async function pressEscape() {
  const event = new Event("keydown", { cancelable: true });
  await act(async () => ui.sheetEscape?.(event));
  return event.defaultPrevented;
}

export function pressKey(target: HTMLElement | undefined, key: string) {
  return act(async () => target!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
}
