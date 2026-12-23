import { VOICE_SHEET_WIDTH } from "./voice-sheet-open";

// The host offers a plugin no place in its layout, so this is the one spot that reaches into it. All of it is
// rules, nothing is set on the host's elements: with the style element gone, the layout is the host's again.
const CHANNEL_LIST = '[data-testid="left-sidebar"]';
// A thread or the voice channel's chat.
const PANEL = '[data-testid="side-panel"]';
const MEMBERS = "[data-open]:not([data-testid])";
// Known by its parts: a host built differently matches no rule, and the sheet covers it.
const ROW = `#root :has(> ${CHANNEL_LIST}):has(> main):has(> ${PANEL}):has(> ${MEMBERS})`;
const WITH_PANEL = `${ROW}:has(> ${PANEL}[data-open="true"])`;
const SETTINGS = "#portal";

// From here on the host lays these out side by side; below, they are drawers and the sheet leaves too little beside it.
const SIDE_BY_SIDE = "(min-width: 1024px)";
// Up to here there is no room for the member list, which the sheet would cover anyway, nor for a panel beside the channel.
const TIGHT = `${SIDE_BY_SIDE} and (max-width: 1535.98px)`;

const RULES = `
@media ${SIDE_BY_SIDE} {
  ${ROW}, ${SETTINGS} { padding-right: ${VOICE_SHEET_WIDTH}px; }
}
@media ${TIGHT} {
  ${ROW} > ${MEMBERS} { display: none; }
  ${WITH_PANEL} { display: grid; grid-template: repeat(2, minmax(0, 1fr)) / auto minmax(0, 1fr); }
  ${WITH_PANEL} > ${CHANNEL_LIST} { grid-area: 1 / 1 / 3 / 2; }
  ${WITH_PANEL} > main { grid-area: 1 / 2; }
  ${WITH_PANEL} > ${PANEL} { grid-area: 2 / 2; width: auto !important; }
  ${WITH_PANEL} > ${PANEL}[data-open="false"] { display: none; }
}`;

/** Keeps Sharkord's channel, chats and settings clear of the voice sheet for as long as it is drawn. */
export const VoiceSheetRoom = () => <style>{RULES}</style>;
